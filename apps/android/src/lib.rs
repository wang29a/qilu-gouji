// All four JNI calls run on the activity's single engine thread. Never keep a
// JNI local reference or a Java-owned pixel buffer beyond the call that made it.
use jni::{
    objects::{JByteBuffer, JObject, JString, JValue},
    sys::jstring,
    JNIEnv,
};
use qilu_table_render::Renderer;
use raw_window_handle::{AndroidDisplayHandle, AndroidNdkWindowHandle};
use rquickjs::{CatchResultExt, Context, Function, Object, Runtime};
use serde_json::Value;
use std::{cell::RefCell, ffi::c_void, ptr::NonNull};
use wgpu::{Surface, SurfaceConfiguration, SurfaceTargetUnsafe};

#[link(name = "android")]
extern "C" {
    fn ANativeWindow_fromSurface(
        env: *mut jni::sys::JNIEnv,
        surface: jni::sys::jobject,
    ) -> *mut c_void;
    fn ANativeWindow_release(ptr: *mut c_void);
}
struct Window(NonNull<c_void>);
impl Drop for Window {
    fn drop(&mut self) {
        unsafe { ANativeWindow_release(self.0.as_ptr()) }
    }
}
struct Image {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}
impl qilu_table_render::Bitmap for Image {
    fn dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }
    fn bytes(&self) -> &[u8] {
        &self.rgba
    }
}
fn raster(
    env: &mut JNIEnv,
    activity: &JObject,
    key: &str,
    h: f32,
    w: f32,
    bold: bool,
) -> Option<Image> {
    env.with_local_frame(8, |env| -> jni::errors::Result<Option<Image>> {
        let name = env.new_string(key)?;
        let result = env
            .call_method(
                activity,
                "raster",
                "(Ljava/lang/String;FFZ)Ljava/nio/ByteBuffer;",
                &[
                    JValue::Object(&name),
                    JValue::Float(h),
                    JValue::Float(w),
                    JValue::Bool(bold as u8),
                ],
            )?
            .l()?;
        if result.is_null() {
            return Ok(None);
        }
        let buf = JByteBuffer::from(result);
        let data = unsafe {
            std::slice::from_raw_parts(
                env.get_direct_buffer_address(&buf)?,
                env.get_direct_buffer_capacity(&buf)?,
            )
        };
        let width = u32::from_le_bytes(data[0..4].try_into().unwrap());
        let height = u32::from_le_bytes(data[4..8].try_into().unwrap());
        Ok(Some(Image {
            width,
            height,
            rgba: data[8..].to_vec(),
        }))
    })
    .ok()
    .flatten()
}

// Field drop order is significant: drop the GPU surface before the native window.
struct Display {
    surface: Surface<'static>,
    renderer: Renderer,
    config: SurfaceConfiguration,
    _window: Window,
}
impl Display {
    fn open(env: &JNIEnv, surface: JObject, width: u32, height: u32) -> Result<Self, String> {
        let window = Window(
            NonNull::new(unsafe { ANativeWindow_fromSurface(env.get_raw(), surface.as_raw()) })
                .ok_or("no surface")?,
        );
        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
            backends: wgpu::Backends::VULKAN | wgpu::Backends::GL,
            ..Default::default()
        });
        let surface = unsafe {
            instance.create_surface_unsafe(SurfaceTargetUnsafe::RawHandle {
                raw_display_handle: AndroidDisplayHandle::new().into(),
                raw_window_handle: AndroidNdkWindowHandle::new(window.0).into(),
            })
        }
        .map_err(|e| e.to_string())?;
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            compatible_surface: Some(&surface),
            ..Default::default()
        }))
        .ok_or("No compatible Android GPU")?;
        let (device, queue) = pollster::block_on(adapter.request_device(
            &wgpu::DeviceDescriptor {
                required_limits:
                    wgpu::Limits::downlevel_defaults().using_resolution(adapter.limits()),
                ..Default::default()
            },
            None,
        ))
        .map_err(|e| e.to_string())?;
        let mut config = surface
            .get_default_config(&adapter, width, height)
            .ok_or("invalid surface")?;
        let caps = surface.get_capabilities(&adapter);
        if let Some(fmt) = caps.formats.iter().find(|f| !f.is_srgb()) {
            config.format = *fmt;
        }
        config.present_mode = wgpu::PresentMode::Fifo;
        surface.configure(&device, &config);
        let renderer = Renderer::new(device, queue, config.format);
        Ok(Self {
            surface,
            renderer,
            config,
            _window: window,
        })
    }
    fn draw(&mut self, env: &mut JNIEnv, activity: &JObject, frame: &Value) {
        let Ok(texture) = self.surface.get_current_texture() else {
            self.surface.configure(&self.renderer.device, &self.config);
            return;
        };
        self.renderer
            .draw(frame, &texture.texture, 1., |s, h, w, b| {
                raster(env, activity, s, h, w, b)
            });
        texture.present();
    }
}
#[derive(Default)]
struct Game {
    network: qilu_table_net::Network,
    context: Option<Context>,
    display: Option<Display>,
}
thread_local! {static GAME:RefCell<Game>=RefCell::new(Game::default());}
impl Game {
    fn dispatch(
        &mut self,
        env: &mut JNIEnv,
        activity: &JObject,
        script: JString,
        input: JString,
        left: i32,
        top: i32,
    ) -> Result<String, String> {
        let cold_start = self.context.is_none().then(std::time::Instant::now);
        if cold_start.is_some() {
            let js: String = env.get_string(&script).map_err(|e| e.to_string())?.into();
            let runtime = Runtime::new().map_err(|e| e.to_string())?;
            runtime.set_max_stack_size(1024 * 1024);
            let ctx = Context::full(&runtime).map_err(|e| e.to_string())?;
            ctx.with(|c| c.eval::<(), _>(js).catch(&c).map_err(|e| e.to_string()))?;
            self.context = Some(ctx);
        }
        let args: String = env.get_string(&input).map_err(|e| e.to_string())?.into();
        let args = if args.starts_with("[\"network\"") {
            let Some(event) = self.network.poll() else {
                return Ok(r#"{"idleNetwork":true}"#.into());
            };
            let mut input: Value = serde_json::from_str(&args).map_err(|e| e.to_string())?;
            input[5] = Value::String(event.to_string());
            input.to_string()
        } else {
            args
        };
        let mut frame = self
            .context
            .as_ref()
            .unwrap()
            .with(|c| -> Result<Value, String> {
                let game: Object = c.globals().get("Qilu").map_err(|e| e.to_string())?;
                let send: Function = game.get("dispatch").map_err(|e| e.to_string())?;
                let dispatch = |input: &str| -> Result<Value, String> {
                    let output: String =
                        send.call((input,)).catch(&c).map_err(|e| e.to_string())?;
                    serde_json::from_str(&output).map_err(|e| e.to_string())
                };
                let mut frame = dispatch(&args)?;
                // Load settings before starting the shared intro. Present only its
                // first frame, keeping the load event's audio, save and display data.
                if let Some(start) = cold_start.filter(|_| frame["damaged"] != true) {
                    let mut intro: Vec<Value> =
                        serde_json::from_str(&args).map_err(|e| e.to_string())?;
                    if intro.first().and_then(Value::as_str) == Some("load") && intro.len() >= 10 {
                        intro.truncate(10);
                        intro[0] = Value::from("intro");
                        intro[5] = Value::Null;
                        intro[7] = Value::from(
                            intro[7].as_u64().unwrap_or(0) + start.elapsed().as_millis() as u64,
                        );
                        let mut opening = dispatch(&Value::Array(intro).to_string())?;
                        frame["ops"] = opening["ops"].take();
                        frame["redraw"] = opening["redraw"].take();
                    }
                }
                Ok(frame)
            })?;
        self.network.commands(&frame);
        frame["online"] = Value::Bool(self.network.active());
        frame.as_object_mut().ok_or("bad frame")?.remove("net");
        if let Some(display) = self
            .display
            .as_mut()
            .filter(|_| frame["unchangedDrag"] != true)
        {
            let scale = frame["scale"].as_f64().unwrap_or(1.);
            if left != 0 || top != 0 {
                if let Some(ops) = frame["ops"].as_array_mut() {
                    for op in ops {
                        op[1] =
                            Value::from(op[1].as_f64().unwrap_or_default() + left as f64 / scale);
                        op[2] =
                            Value::from(op[2].as_f64().unwrap_or_default() + top as f64 / scale);
                    }
                }
            }
            display.draw(env, activity, &frame);
        }
        // Only timer, persistence, and audio commands cross back into Java.
        frame.as_object_mut().ok_or("bad frame")?.remove("ops");
        Ok(frame.to_string())
    }
}
#[no_mangle]
pub extern "system" fn Java_com_qilugouji_offline_Main_attach(
    mut env: JNIEnv,
    _: JObject,
    surface: JObject,
    w: i32,
    h: i32,
) {
    GAME.with(|slot| {
        let mut game = slot.borrow_mut();
        game.display = None;
        if !surface.is_null() && w > 0 && h > 0 {
            match Display::open(&env, surface, w as u32, h as u32) {
                Ok(display) => game.display = Some(display),
                Err(e) => {
                    let _ = env.throw_new("java/lang/IllegalStateException", e);
                }
            }
        }
    });
}
#[no_mangle]
pub extern "system" fn Java_com_qilugouji_offline_Main_step(
    mut env: JNIEnv,
    activity: JObject,
    js: JString,
    args: JString,
    left: i32,
    top: i32,
) -> jstring {
    let result = GAME.with(|s| {
        s.borrow_mut()
            .dispatch(&mut env, &activity, js, args, left, top)
    });
    match result {
        Ok(s) => env.new_string(s).map(|j| j.into_raw()).unwrap_or_default(),
        Err(e) => {
            let _ = env.throw_new("java/lang/IllegalStateException", e);
            std::ptr::null_mut()
        }
    }
}
#[no_mangle]
pub extern "system" fn Java_com_qilugouji_offline_Main_close(_: JNIEnv, _: JObject) {
    GAME.with(|s| *s.borrow_mut() = Game::default());
}
