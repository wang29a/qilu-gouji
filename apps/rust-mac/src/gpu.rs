use crate::host::{self, Bitmap};
use qilu_table_render::Renderer;
use serde_json::Value;
use std::{path::Path, sync::Arc};
use wgpu::*;
use winit::window::Window;
pub const FORMAT: TextureFormat = TextureFormat::Bgra8Unorm;

impl qilu_table_render::Bitmap for Bitmap {
    fn dimensions(&self) -> (u32, u32) {
        (self.w, self.h)
    }
    fn bytes(&self) -> &[u8] {
        Bitmap::bytes(self)
    }
}
pub struct Gpu {
    pub renderer: Renderer,
}
fn extent(w: u32, h: u32) -> Extent3d {
    Extent3d {
        width: w,
        height: h,
        depth_or_array_layers: 1,
    }
}
impl Gpu {
    pub fn new(window: Option<Arc<Window>>) -> (Self, Option<Surface<'static>>) {
        let instance = Instance::new(&InstanceDescriptor {
            #[cfg(windows)]
            backends: Backends::DX12 | Backends::VULKAN,
            #[cfg(not(windows))]
            backends: Backends::METAL,
            ..Default::default()
        });
        let surface = window.map(|w| instance.create_surface(w).unwrap());
        let adapter = pollster::block_on(instance.request_adapter(&RequestAdapterOptions {
            compatible_surface: surface.as_ref(),
            ..Default::default()
        }))
        .expect("No compatible GPU");
        let info = adapter.get_info();
        eprintln!("{} {:?}", info.name, info.backend);
        let (device, queue) =
            pollster::block_on(adapter.request_device(&DeviceDescriptor::default(), None)).unwrap();
        (
            Self {
                renderer: Renderer::new(device, queue, FORMAT),
            },
            surface,
        )
    }
    pub fn draw(&mut self, f: &Value, target: &Texture, dpi: f32, wait: bool) {
        let index = self.renderer.draw(f, target, dpi, Bitmap::new);
        if wait {
            let _ = self
                .renderer
                .device
                .poll(Maintain::WaitForSubmissionIndex(index));
        }
    }
    pub fn offscreen(&self, w: u32, h: u32) -> Texture {
        self.renderer.device.create_texture(&TextureDescriptor {
            label: None,
            size: extent(w, h),
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: FORMAT,
            usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::COPY_SRC,
            view_formats: &[],
        })
    }
    pub fn snapshot(&self, target: &Texture, path: &Path) {
        let (w, h) = (target.width(), target.height());
        let stride = (w * 4).next_multiple_of(256);
        let buffer = self.renderer.device.create_buffer(&BufferDescriptor {
            label: None,
            size: (stride * h) as u64,
            usage: BufferUsages::COPY_DST | BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = self
            .renderer
            .device
            .create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            target.as_image_copy(),
            TexelCopyBufferInfo {
                buffer: &buffer,
                layout: TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(stride),
                    rows_per_image: None,
                },
            },
            target.size(),
        );
        self.renderer.queue.submit([enc.finish()]);
        buffer.slice(..).map_async(MapMode::Read, |r| r.unwrap());
        let _ = self.renderer.device.poll(Maintain::Wait);
        let mut pixels = Vec::new();
        for row in buffer
            .slice(..)
            .get_mapped_range()
            .chunks_exact(stride as usize)
        {
            pixels.extend_from_slice(&row[..w as usize * 4]);
        }
        host::png(path, &pixels, w, h);
    }
}
