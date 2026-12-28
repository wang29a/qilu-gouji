//! Draw a TS display list into a wgpu target. The host owns the surface, clock,
//! presentation, platform font service, image decoder and screenshot readback.
use bytemuck::{Pod, Zeroable};
use serde_json::Value;
use std::{borrow::Cow, collections::HashMap};
use wgpu::*;

/// Premultiplied RGBA8, tightly packed. Storage only has to outlive write_texture.
pub trait Bitmap {
    fn dimensions(&self) -> (u32, u32);
    fn bytes(&self) -> &[u8];
}
#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct Sprite {
    rect: [f32; 4],
    rotation_scale: [f32; 4],
    tint: [f32; 4],
    radius: f32,
    layer: u32,
}
// One independent array layer per face (52 cards, two jokers, one back).
// Unlike atlas UVs, linear filtering cannot bleed across the card edge.
const DECK_LAYERS: u32 = 55;
struct Deck {
    texture: Texture,
    group: BindGroup,
    next: u32,
    used: u64,
}
struct Tile {
    layer: u32,
    in_deck: bool,
    group: BindGroup,
    w: u32,
    h: u32,
    used: u64,
}
pub struct Renderer {
    pub device: Device,
    pub queue: Queue,
    pipeline: RenderPipeline,
    sampler: Sampler,
    tiles: HashMap<String, Tile>,
    counter: u64,
    deck: Option<Deck>,
    pub last_draw_count: usize,
    instances: Buffer,
    sprites: Vec<Sprite>,
    batches: Vec<(BindGroup, u32)>,
}
fn color(hex: &str) -> [f32; 4] {
    let n = u32::from_str_radix(hex, 16).unwrap();
    let a = if hex.len() == 8 {
        (n >> 24) as f32 / 255.
    } else {
        1.
    };
    let c = |s: u32| ((n >> s) & 255) as f32 * a / 255.;
    [c(16), c(8), c(0), a]
}
fn extent(w: u32, h: u32) -> Extent3d {
    Extent3d {
        width: w,
        height: h,
        depth_or_array_layers: 1,
    }
}
impl Renderer {
    pub fn new(device: Device, queue: Queue, format: TextureFormat) -> Self {
        let shader = device.create_shader_module(include_wgsl!("table.wgsl"));
        let pipeline = device.create_render_pipeline(&RenderPipelineDescriptor {
            label: Some("Qilu 2D"),
            layout: None,
            cache: None,
            vertex: VertexState {
                module: &shader,
                entry_point: Some("vertex"),
                compilation_options: Default::default(),
                buffers: &[VertexBufferLayout {
                    array_stride: std::mem::size_of::<Sprite>() as u64,
                    step_mode: VertexStepMode::Instance,
                    attributes: &vertex_attr_array![0=>Float32x4, 1=>Float32x4, 2=>Float32x4, 3=>Float32, 4=>Uint32],
                }],
            },
            primitive: PrimitiveState {
                topology: PrimitiveTopology::TriangleStrip,
                ..Default::default()
            },
            fragment: Some(FragmentState {
                module: &shader,
                entry_point: Some("fragment"),
                compilation_options: Default::default(),
                targets: &[Some(ColorTargetState {
                    format,
                    blend: Some(BlendState::PREMULTIPLIED_ALPHA_BLENDING),
                    write_mask: ColorWrites::ALL,
                })],
            }),
            depth_stencil: None,
            multisample: Default::default(),
            multiview: None,
        });
        let sampler = device.create_sampler(&SamplerDescriptor {
            min_filter: FilterMode::Linear,
            mag_filter: FilterMode::Linear,
            ..Default::default()
        });
        let instances = device.create_buffer(&BufferDescriptor {
            label: None,
            size: 65536,
            usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Self {
            device,
            queue,
            pipeline,
            sampler,
            instances,
            tiles: HashMap::new(),
            counter: 0,
            deck: None,
            last_draw_count: 0,
            sprites: Vec::new(),
            batches: Vec::new(),
        }
    }
    fn texture(&self, w: u32, h: u32, layers: u32) -> (Texture, BindGroup) {
        let tex = self.device.create_texture(&TextureDescriptor {
            label: None,
            size: Extent3d {
                depth_or_array_layers: layers,
                ..extent(w, h)
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Rgba8Unorm,
            usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let view = tex.create_view(&TextureViewDescriptor {
            dimension: Some(TextureViewDimension::D2Array),
            ..Default::default()
        });
        let group = self.device.create_bind_group(&BindGroupDescriptor {
            label: None,
            layout: &self.pipeline.get_bind_group_layout(0),
            entries: &[
                BindGroupEntry {
                    binding: 0,
                    resource: BindingResource::TextureView(&view),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::Sampler(&self.sampler),
                },
            ],
        });
        (tex, group)
    }
    fn upload(&mut self, pixels: &[u8], w: u32, h: u32, card: bool) -> Tile {
        let in_deck =
            card && (w, h) == (210, 300) && self.deck.as_ref().is_none_or(|d| d.next < DECK_LAYERS);
        let (tex, group, layer) = if in_deck {
            if self.deck.is_none() {
                let (texture, group) = self.texture(w, h, DECK_LAYERS);
                self.deck = Some(Deck {
                    texture,
                    group,
                    next: 0,
                    used: self.counter,
                });
            }
            let deck = self.deck.as_mut().unwrap();
            let layer = deck.next;
            deck.next += 1;
            (deck.texture.clone(), deck.group.clone(), layer)
        } else {
            let (tex, group) = self.texture(w, h, 1);
            (tex, group, 0)
        };
        self.queue.write_texture(
            TexelCopyTextureInfo {
                origin: Origin3d {
                    z: layer,
                    ..Default::default()
                },
                ..tex.as_image_copy()
            },
            pixels,
            TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(4 * w),
                rows_per_image: None,
            },
            extent(w, h),
        );
        Tile {
            layer,
            in_deck,
            group,
            w,
            h,
            used: self.counter,
        }
    }
    pub fn draw<B: Bitmap>(
        &mut self,
        f: &Value,
        target: &Texture,
        dpi: f32,
        mut decode: impl FnMut(&str, f32, f32, bool) -> Option<B>,
    ) -> SubmissionIndex {
        self.counter += 1;
        let screen = [2. / target.width() as f32, -2. / target.height() as f32];
        let scale = f["scale"].as_f64().unwrap() as f32 * dpi;
        let ops = f["ops"].as_array().unwrap();
        // Reuse both buffers between frames. Only allocate owned asset keys on cache misses.
        let mut data = std::mem::take(&mut self.sprites);
        let mut groups = std::mem::take(&mut self.batches);
        for o in ops {
            let num = |i: usize| o[i].as_f64().unwrap_or(0.) as f32;
            let (mut x, mut y, mut w, mut h) = (
                num(1) * scale,
                num(2) * scale,
                num(3) * scale,
                num(4) * scale,
            );
            let val = o[5].as_str().unwrap();
            let kind = o[0].as_u64().unwrap();
            let mut radius = -1.;
            let mut angle = 0.;
            let (key, tint) = match kind {
                0 => {
                    radius = num(6) * scale;
                    (Cow::Borrowed("#"), color(val))
                }
                1 => {
                    angle = num(7);
                    (Cow::Borrowed(val), [num(6); 4])
                }
                2 => (
                    Cow::Owned(format!("T:{:.2}:{:.2}:{}:{}", w, h, num(7), val)),
                    color(o[6].as_str().unwrap()),
                ),
                _ => unreachable!(),
            };
            if !self.tiles.contains_key(key.as_ref()) {
                let t = if kind == 0 {
                    self.upload(&[255; 4], 1, 1, false)
                } else {
                    match decode(val, if kind == 2 { h } else { 0. }, w, num(7) == 1.) {
                        Some(img) => {
                            let (iw, ih) = img.dimensions();
                            self.upload(
                                img.bytes(),
                                iw,
                                ih,
                                kind == 1 && (val.starts_with("card") || val == "back.png"),
                            )
                        }
                        None => {
                            eprintln!("Failed to decode {val}");
                            self.upload(&[0; 4], 1, 1, false)
                        }
                    }
                };
                self.tiles.insert(key.to_string(), t);
            }
            let tile = self.tiles.get_mut(key.as_ref()).unwrap();
            tile.used = self.counter;
            if kind == 2 {
                w = tile.w as f32;
                h = tile.h as f32;
                x = (x - w * 0.5).round();
                y = (y - h * 0.5).round();
            }
            if kind == 1 && o.as_array().unwrap().len() == 7 {
                x = x.round();
                y = y.round();
                w = w.round();
                h = h.round();
            }
            if tile.in_deck {
                self.deck.as_mut().unwrap().used = self.counter;
            }
            // The solid shader path never samples a texture. Keep shadows in
            // the adjacent draw without changing painter order or blending.
            if groups.is_empty() || (kind != 0 && groups.last().unwrap().0 != tile.group) {
                groups.push((tile.group.clone(), data.len() as u32));
            }
            data.push(Sprite {
                rect: [x + w * 0.5, y + h * 0.5, w, h],
                rotation_scale: [angle.cos(), angle.sin(), screen[0], screen[1]],
                tint,
                radius,
                layer: tile.layer,
            });
        }
        // Evict stale text on resize, old scenery after transitions and inactive card sets.
        self.last_draw_count = groups.len();
        if self
            .deck
            .as_ref()
            .is_some_and(|d| self.counter - d.used > 180)
        {
            self.deck = None;
        }
        self.tiles.retain(|k, t| {
            if t.in_deck {
                return self.deck.is_some();
            }
            self.counter - t.used
                <= if k.starts_with("T:") || k.ends_with(".jpg") {
                    2
                } else {
                    180
                }
        });
        let bytes = bytemuck::cast_slice(&data);
        if bytes.len() as u64 > self.instances.size() {
            self.instances = self.device.create_buffer(&BufferDescriptor {
                label: None,
                size: bytes.len().next_power_of_two() as u64,
                usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
        }
        self.queue.write_buffer(&self.instances, 0, bytes);
        let view = target.create_view(&Default::default());
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&RenderPassDescriptor {
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: &view,
                    resolve_target: None,
                    ops: Operations {
                        load: LoadOp::Clear(Color::BLACK),
                        store: StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_vertex_buffer(0, self.instances.slice(..));
            for (i, (g, start)) in groups.iter().enumerate() {
                let end = groups.get(i + 1).map_or(data.len() as u32, |v| v.1);
                pass.set_bind_group(0, g, &[]);
                pass.draw(0..4, *start..end);
            }
        }
        data.clear();
        groups.clear();
        self.sprites = data;
        self.batches = groups;
        self.queue.submit([encoder.finish()])
    }
}
