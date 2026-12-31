// All platform state belongs to the winit event thread. QuickJS runs only the
// bundled game entry point and has no file or network bindings.
use rquickjs::{CatchResultExt, Context, Function, Object, Runtime};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
};

extern "C" {
    fn qilu_assets(dir: *const u16) -> bool;
    fn qilu_sound(track: i32, gain: i32, slot: i32, samples: *const i16, len: usize);
    fn qilu_error();
}

pub fn install_panic_handler() {
    std::panic::set_hook(Box::new(|info| {
        let path = std::env::temp_dir().join("QiluGouji-error.log");
        let _ = fs::write(path, info.to_string());
        if std::env::args_os().len() == 1 {
            unsafe { qilu_error() };
        }
    }));
}

pub struct Platform {
    context: Context,
    assets: PathBuf,
    clips: HashMap<String, Vec<i16>>,
}
impl Platform {
    pub fn open(assets: &Path) -> Self {
        let path: Vec<_> = assets.as_os_str().encode_wide().chain(Some(0)).collect();
        assert!(unsafe { qilu_assets(path.as_ptr()) });
        let rt = Runtime::new().unwrap();
        rt.set_max_stack_size(1024 * 1024);
        let context = Context::full(&rt).unwrap();
        let script = fs::read(assets.join("game.js")).expect("Missing assets/game.js");
        context.with(|ctx| ctx.eval::<(), _>(script).catch(&ctx).unwrap());
        Self {
            context,
            assets: assets.into(),
            clips: HashMap::new(),
        }
    }
    pub fn dispatch(&self, input: String) -> Value {
        let data: String = self.context.with(|ctx| {
            let game: Object = ctx.globals().get("Qilu").unwrap();
            let dispatch: Function = game.get("dispatch").unwrap();
            dispatch.call((input,)).catch(&ctx).unwrap()
        });
        serde_json::from_str(&data).expect("Invalid game frame")
    }
    pub fn audio(&mut self, f: &Value) {
        let track = if f["stopAudio"] == true {
            -1
        } else {
            match f["music"].as_str() {
                Some("lake") => 1,
                Some("table") => 2,
                _ => 0,
            }
        };
        let level = (160. * f["musicGain"].as_f64().unwrap_or(1.)).round() as i32;
        // Apply music and stop commands even if no buffer changes.
        unsafe { qilu_sound(track, level, -1, std::ptr::null(), 0) };
        let Some(changes) = f["audioTracks"].as_array().filter(|_| track >= 0) else {
            return;
        };
        for (slot, change) in changes.iter().enumerate() {
            let Some(parts) = change.as_array() else {
                continue;
            };
            let mut mix = Vec::<i16>::new();
            for part in parts {
                let name = part[0].as_str().unwrap();
                let at = part[1].as_u64().unwrap() as usize;
                let gain = part[2].as_f64().unwrap();
                let trim = part[3].as_u64().unwrap() as usize;
                let samples = self.clips.entry(name.to_owned()).or_insert_with(|| {
                    let wav = fs::read(self.assets.join(format!("{name}.wav"))).unwrap();
                    wav[44..]
                        .chunks_exact(2)
                        .map(|b| i16::from_le_bytes([b[0], b[1]]))
                        .collect()
                });
                let count = samples.len().saturating_sub(trim);
                mix.resize(mix.len().max(at + count), 0);
                for (dest, src) in mix[at..].iter_mut().zip(&samples[..count]) {
                    *dest = (*dest as f64 + (*src as f64 * gain).round()) as i16;
                }
            }
            // The host retains a private copy while waveOut is playing.
            unsafe { qilu_sound(track, level, slot as i32, mix.as_ptr(), mix.len()) };
        }
    }
}
