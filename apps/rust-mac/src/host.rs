use serde_json::{json, Value};
use std::{
    ffi::{c_char, c_void, CString},
    fs,
    path::{Path, PathBuf},
};

extern "C" {
    #[cfg(not(windows))]
    fn qilu_open(path: *const c_char) -> bool;
    #[cfg(not(windows))]
    fn qilu_call(input: *const c_char) -> *mut c_char;
    #[cfg(not(windows))]
    fn qilu_audio(song: *const c_char, stop: bool, mix: *const c_char, volume: f32);
    fn qilu_bitmap(
        key: *const c_char,
        size: f64,
        limit: f64,
        bold: bool,
        w: *mut i32,
        h: *mut i32,
    ) -> *mut u8;
    fn qilu_png(path: *const c_char, pixels: *const u8, w: i32, h: i32) -> bool;
    fn free(ptr: *mut c_void);
}
pub fn png(path: &Path, rgba: &[u8], w: u32, h: u32) {
    assert_eq!(rgba.len(), (w * h * 4) as usize);
    let path = CString::new(path.as_os_str().as_encoded_bytes()).unwrap();
    assert!(unsafe { qilu_png(path.as_ptr(), rgba.as_ptr(), w as i32, h as i32) });
}
pub struct Bitmap {
    ptr: *mut u8,
    pub w: u32,
    pub h: u32,
}
impl Bitmap {
    pub fn new(name: &str, size: f32, limit: f32, bold: bool) -> Option<Self> {
        let mut w = 0;
        let mut h = 0;
        let key = CString::new(name).unwrap();
        let ptr = unsafe {
            qilu_bitmap(
                key.as_ptr(),
                size as f64,
                limit as f64,
                bold,
                &mut w,
                &mut h,
            )
        };
        if ptr.is_null() {
            return None;
        }
        Some(Self {
            ptr,
            w: w as u32,
            h: h as u32,
        })
    }
    pub fn bytes(&self) -> &[u8] {
        unsafe { std::slice::from_raw_parts(self.ptr, (self.w * self.h * 4) as usize) }
    }
}
impl Drop for Bitmap {
    fn drop(&mut self) {
        unsafe { free(self.ptr.cast()) }
    }
}

pub struct Game {
    #[cfg(windows)]
    platform: crate::platform::Platform,
    pub frame: Value,
    storage: PathBuf,
    trusted: bool,
    pub size: [f64; 2],
    pub next_tick: Option<f64>,
    turn: String,
    pub network: qilu_table_net::Network,
    pending: Option<Value>,
}
impl Game {
    pub fn new(assets: &Path, storage: PathBuf, size: [f64; 2]) -> Self {
        #[cfg(not(windows))]
        {
            let path = CString::new(assets.as_os_str().as_encoded_bytes()).unwrap();
            assert!(
                unsafe { qilu_open(path.as_ptr()) },
                "Missing or invalid game.js"
            );
        }
        Self {
            #[cfg(windows)]
            platform: crate::platform::Platform::open(assets),
            frame: Value::Null,
            storage,
            trusted: false,
            size,
            next_tick: None,
            turn: String::new(),
            network: Default::default(),
            pending: None,
        }
    }
    pub fn poll(&mut self) -> bool {
        self.pending = self.network.poll();
        self.pending.is_some()
    }
    pub fn send(&mut self, kind: &str, pt: [f64; 2], now: f64) {
        let save = match kind {
            "network" => match self.pending.take() {
                Some(event) => event.to_string(),
                None => return,
            },
            "load" => crate::storage::read(&self.storage),
            "backup" => fs::read_to_string(self.storage.with_extension("bak")).unwrap_or_default(),
            _ => String::new(),
        };
        let has_save = !save.is_empty();
        let mut request = json!([
            kind,
            self.size[0],
            self.size[1],
            pt[0],
            pt[1],
            save,
            [0, 0, 0, 0],
            now,
            1,
            false
        ]);
        if kind == "load" && has_save {
            if let Some(hand) = crate::storage::read_hand(&self.storage) {
                let fields = request.as_array_mut().unwrap();
                fields.push(Value::Null); // Android pointer history
                fields.push(Value::String(hand));
            }
        }
        let input = request.to_string();
        #[cfg(windows)]
        {
            self.frame = self.platform.dispatch(input);
        }
        #[cfg(not(windows))]
        {
            let input = CString::new(input).unwrap();
            let ptr = unsafe { qilu_call(input.as_ptr()) };
            assert!(!ptr.is_null(), "dispatch failed for {kind}");
            let result =
                unsafe { serde_json::from_slice(std::ffi::CStr::from_ptr(ptr).to_bytes()) };
            unsafe { free(ptr.cast()) }
            self.frame = result.expect("invalid Qilu.dispatch response");
        }
        let f = &self.frame;
        if f["repaintOnly"] == true {
            return;
        }
        self.network.commands(f);
        if kind == "load" {
            self.trusted = has_save && f["damaged"] != true;
            if !self.trusted && self.storage.with_extension("bak").is_file() {
                return self.send("backup", [0.; 2], now);
            }
        }
        let write = if let Some(save) = f["save"].as_str() {
            crate::storage::write(&self.storage, save, self.trusted).map(|_| self.trusted = true)
        } else if let Some(hand) = f["handDraft"].as_str() {
            crate::storage::write_hand(&self.storage, hand)
        } else {
            Ok(())
        };
        if let Err(e) = write {
            eprintln!("Save failed: {e}");
            if kind != "saveError" {
                return self.send("saveError", [0.; 2], now);
            }
        }
        #[cfg(windows)]
        self.platform.audio(f);
        #[cfg(not(windows))]
        {
            let song = CString::new(f["music"].as_str().unwrap_or("")).unwrap();
            let mix = f["audioTracks"]
                .as_array()
                .filter(|a| !a.is_empty())
                .map(|a| CString::new(serde_json::to_string(a).unwrap()).unwrap());
            unsafe {
                qilu_audio(
                    song.as_ptr(),
                    f["stopAudio"] == true,
                    mix.as_ref().map_or(std::ptr::null(), |s| s.as_ptr()),
                    f["musicGain"].as_f64().unwrap_or(1.) as f32,
                )
            }
        }
        let turn = f["turn"].as_str().unwrap();
        let delay = f["after"].as_f64().unwrap();
        if delay == 0. || (kind == "suspend" && !self.network.active()) {
            self.next_tick = None
        } else if self.turn != turn || self.next_tick.is_none() || kind == "tick" {
            self.next_tick = Some(now + delay)
        }
        self.turn = turn.into();
    }
    pub fn redraw(&self) -> f64 {
        self.frame["redraw"].as_f64().unwrap_or(0.)
    }
}
