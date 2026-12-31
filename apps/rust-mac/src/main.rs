#![cfg_attr(windows, windows_subsystem = "windows")]
mod gpu;
mod host;
#[cfg(test)]
mod lan_test;
#[cfg(windows)]
#[path = "../windows/platform.rs"]
mod platform;
mod storage;
mod tests;
use gpu::Gpu;
use host::Game;
use std::{
    path::PathBuf,
    sync::Arc,
    time::{Duration, Instant},
};
use wgpu::{Surface, SurfaceConfiguration, SurfaceError};
use winit::{
    application::ApplicationHandler,
    dpi::LogicalSize,
    event::{ElementState, MouseButton, WindowEvent},
    event_loop::{ActiveEventLoop, ControlFlow, EventLoop},
    keyboard::{Key, ModifiersState, NamedKey},
    window::{Fullscreen, Window, WindowId},
};

#[cfg(windows)]
fn resources() -> PathBuf {
    std::env::current_exe()
        .unwrap()
        .parent()
        .unwrap()
        .join("assets")
}
#[cfg(not(windows))]
fn resources() -> PathBuf {
    let app = std::env::current_exe()
        .unwrap()
        .parent()
        .unwrap()
        .join("../Resources/assets");
    if app.join("game.js").exists() {
        app
    } else {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("build/assets")
    }
}
#[cfg(windows)]
fn storage() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap()).join("QiluGouji/solo.json")
}
#[cfg(not(windows))]
fn storage() -> PathBuf {
    PathBuf::from(std::env::var_os("HOME").unwrap())
        .join("Library/Application Support")
        .join(if option_env!("QILU_PREVIEW").is_some() {
            "QiluGoujiMetalPreview"
        } else {
            "QiluGoujiMetal"
        })
        .join("solo.json")
}
struct Table {
    window: Arc<Window>,
    gpu: Gpu,
    surface: Surface<'static>,
    config: SurfaceConfiguration,
    game: Game,
    epoch: Instant,
    paint_at: Option<f64>,
    present_at: Option<f64>,
    last_present: f64,
    fps: f64,
    fullscreen: bool,
    resolution: Option<usize>,
    mouse: [f64; 2],
    pressed: bool,
    mods: ModifiersState,
    sleeping: bool,
    hidden: bool,
    last_hover: f64,
    poll_at: f64,
    live: Option<tests::Live>,
}
impl Table {
    fn time(&self) -> f64 {
        self.epoch.elapsed().as_secs_f64() * 1000.
    }
    fn schedule(&mut self, now: f64) {
        let delay = self.game.redraw();
        // Animation samples use the chosen cadence. Static panels and idle
        // scenery retain the slower or event-driven schedule from the game.
        let interval = if self.fps > 0. { 1000. / self.fps } else { 0. };
        let next = self.last_present + interval;
        let delay = if delay == 16. && self.live.is_none() {
            interval.max(1.)
        } else {
            delay
        };
        self.paint_at = (delay > 0.).then_some(now + delay);
        if now >= next || self.live.is_some() {
            self.present_at = None;
            self.window.request_redraw();
        } else {
            self.present_at = Some(next);
        }
    }
    fn send(&mut self, kind: &str) {
        let now = self.time();
        self.game.send(kind, self.mouse, now);
        if self.live.is_none() && !self.game.frame["display"].is_null() {
            let d = &self.game.frame["display"];
            self.fps = d["fps"].as_f64().unwrap_or(60.);
            let mode = if d["vsync"] == false {
                wgpu::PresentMode::AutoNoVsync
            } else {
                wgpu::PresentMode::Fifo
            };
            if self.config.present_mode != mode {
                self.config.present_mode = mode;
                self.surface
                    .configure(&self.gpu.renderer.device, &self.config);
            }
            let fullscreen = d["fullscreen"] == true;
            let w = d["width"].as_f64().unwrap_or(1220.);
            let h = d["height"].as_f64().unwrap_or(740.);
            if fullscreen != self.fullscreen {
                self.fullscreen = fullscreen;
                self.window
                    .set_fullscreen(fullscreen.then_some(Fullscreen::Borderless(None)));
            }
            if !fullscreen && self.resolution != Some(w as usize) {
                self.resolution = Some(w as usize);
                let _ = self.window.request_inner_size(LogicalSize::new(w, h));
            }
        }
        self.schedule(now);
    }
    fn resize(&mut self) {
        let size = self.window.inner_size();
        if size.width == 0 || size.height == 0 {
            return;
        }
        self.config.width = size.width;
        self.config.height = size.height;
        self.surface
            .configure(&self.gpu.renderer.device, &self.config);
        let s = size.to_logical::<f64>(self.window.scale_factor());
        self.game.size = [s.width, s.height];
        self.pressed = false;
        let active = self.window.fullscreen().is_some();
        if self.live.is_none() && active != self.fullscreen {
            self.fullscreen = active;
            self.send(if active { "osFullscreen" } else { "osWindowed" });
        } else {
            self.send("resize");
        }
    }
    fn paint(&mut self, ev: &ActiveEventLoop) {
        if self.hidden {
            return;
        }
        let next = self.last_present + 1000. / self.fps;
        if self.live.is_none() && self.fps > 0. && self.time() < next {
            self.present_at = Some(next);
            return;
        }
        self.present_at = None;
        match self.surface.get_current_texture() {
            Ok(frame) => {
                self.gpu.draw(
                    &self.game.frame,
                    &frame.texture,
                    self.window.scale_factor() as f32,
                    false,
                );
                frame.present();
                let t = self.time();
                self.last_present = t;
                if let Some(run) = &mut self.live {
                    run.record(t, self.game.redraw());
                }
            }
            Err(SurfaceError::Lost | SurfaceError::Outdated) => self.resize(),
            Err(SurfaceError::OutOfMemory) => ev.exit(),
            Err(_) => self.window.request_redraw(),
        }
    }
    fn input(&mut self, key: Key, ev: &ActiveEventLoop) {
        let command = if cfg!(windows) {
            self.mods.control_key()
        } else {
            self.mods.super_key()
        };
        match key {
            Key::Character(s) if command => match s.as_str() {
                "=" | "+" => self.send("zoomIn"),
                "-" | "_" => self.send("zoomOut"),
                "0" => self.send("zoomReset"),
                "q" | "w" => ev.exit(),
                _ => (),
            },
            Key::Named(NamedKey::Backspace) => self.send("key:delete"),
            Key::Named(NamedKey::Escape) => self.send("key:escape"),
            Key::Named(NamedKey::Enter) => {
                self.send("key:enter");
                if self.game.frame["requestExit"] == true {
                    ev.exit();
                }
            }
            Key::Named(NamedKey::ArrowUp | NamedKey::ArrowLeft) => self.send("key:prev"),
            Key::Named(NamedKey::ArrowDown | NamedKey::ArrowRight) => self.send("key:next"),
            Key::Character(s) if !self.mods.control_key() && !self.mods.alt_key() => {
                let ch = s.to_lowercase();
                if ch.len() == 1
                    && (ch.as_bytes()[0].is_ascii_alphanumeric() || ".-:".contains(&ch))
                {
                    self.send(&format!("key:{ch}"))
                }
            }
            _ => (),
        }
    }
}
struct App {
    table: Option<Table>,
    bench: Option<PathBuf>,
}
impl ApplicationHandler for App {
    fn resumed(&mut self, ev: &ActiveEventLoop) {
        if self.table.is_some() {
            return;
        }
        let test = self.bench.is_some();
        let size = if test {
            LogicalSize::new(1100., 650.)
        } else {
            LogicalSize::new(1220., 740.)
        };
        let attr = Window::default_attributes()
            .with_title(if option_env!("QILU_PREVIEW").is_some() {
                "齐鲁够级 · 棋逢对手"
            } else {
                "齐鲁够级"
            })
            .with_inner_size(size)
            .with_min_inner_size(LogicalSize::new(820., 510.))
            .with_visible(false)
            .with_active(!test);
        #[cfg(windows)]
        let attr = {
            use winit::platform::windows::{IconExtWindows, WindowAttributesExtWindows};
            let icon = winit::window::Icon::from_resource(1, None).ok();
            attr.with_window_icon(icon.clone()).with_taskbar_icon(icon)
        };
        let window = Arc::new(ev.create_window(attr).unwrap());
        let (gpu, surface) = Gpu::new(Some(window.clone()));
        let surface = surface.unwrap();
        let physical = window.inner_size();
        if test && cfg!(target_os = "macos") {
            assert_eq!(
                window.scale_factor(),
                2.0,
                "Benchmark requires a Retina display"
            );
        }
        let config = SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: gpu::FORMAT,
            width: physical.width,
            height: physical.height,
            present_mode: wgpu::PresentMode::Fifo,
            desired_maximum_frame_latency: 2,
            alpha_mode: wgpu::CompositeAlphaMode::Auto,
            view_formats: vec![],
        };
        surface.configure(&gpu.renderer.device, &config);
        let storage = self
            .bench
            .as_ref()
            .map(|p| p.join("rust-live.json"))
            .unwrap_or_else(storage);
        let size = physical.to_logical::<f64>(window.scale_factor());
        let game = Game::new(&resources(), storage, [size.width, size.height]);
        let mut t = Table {
            window,
            gpu,
            surface,
            config,
            game,
            epoch: Instant::now(),
            paint_at: None,
            present_at: None,
            last_present: -1000.,
            fps: 60.,
            fullscreen: false,
            resolution: None,
            mouse: [0.; 2],
            pressed: false,
            mods: ModifiersState::empty(),
            sleeping: false,
            hidden: false,
            last_hover: 0.,
            poll_at: 0.,
            live: self.bench.as_ref().map(|_| tests::Live::new()),
        };
        t.send("load");
        if !test {
            t.send("intro");
        }
        t.window.set_visible(true);
        if !test {
            t.window.focus_window()
        }
        self.table = Some(t);
    }
    fn window_event(&mut self, ev: &ActiveEventLoop, _id: WindowId, e: WindowEvent) {
        let Some(t) = self.table.as_mut() else { return };
        match e {
            WindowEvent::CloseRequested => ev.exit(),
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => t.resize(),
            WindowEvent::RedrawRequested => t.paint(ev),
            WindowEvent::Occluded(hidden) => {
                t.hidden = hidden;
                if let Some(run) = &mut t.live {
                    run.hidden = hidden;
                    run.occluded |= hidden;
                }
                if !hidden {
                    t.window.request_redraw()
                }
            }
            _ if t.live.is_some() => (),
            WindowEvent::Focused(active) => {
                if t.sleeping == active {
                    t.sleeping = !active;
                    t.pressed = false;
                    t.send(if active { "wake" } else { "suspend" });
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                let p = position.to_logical(t.window.scale_factor());
                t.mouse = [p.x, p.y];
                if t.pressed {
                    t.send("drag")
                } else if !t.sleeping && t.time() - t.last_hover >= 16. {
                    t.last_hover = t.time();
                    t.send("hover")
                }
            }
            WindowEvent::CursorLeft { .. } if !t.pressed => {
                t.mouse = [-1.; 2];
                t.send("hover")
            }
            WindowEvent::MouseInput {
                button: MouseButton::Left,
                state,
                ..
            } => {
                t.pressed = state == ElementState::Pressed;
                t.send(if t.pressed { "down" } else { "up" });
                if !t.pressed && t.game.frame["requestExit"] == true {
                    ev.exit();
                }
            }
            WindowEvent::MouseInput {
                button: MouseButton::Right,
                state: ElementState::Pressed,
                ..
            } if !t.pressed => t.send("key:escape"),
            WindowEvent::ModifiersChanged(m) => t.mods = m.state(),
            WindowEvent::KeyboardInput { event, .. }
                if !event.repeat && event.logical_key == Key::Named(NamedKey::Space) =>
            {
                t.send(if event.state == ElementState::Pressed {
                    "peekDown"
                } else {
                    "peekUp"
                })
            }
            WindowEvent::KeyboardInput { event, .. }
                if !event.repeat && event.state == ElementState::Pressed =>
            {
                t.input(event.logical_key, ev)
            }
            _ => (),
        }
    }
    fn exiting(&mut self, _ev: &ActiveEventLoop) {
        // Close and Cmd-Q can precede focus loss. Save a finished selection,
        // cancelling any pointer gesture that did not receive its release.
        if let Some(t) = self.table.as_mut().filter(|t| t.live.is_none()) {
            t.game.send("suspend", [0.; 2], t.time());
        }
    }
    fn about_to_wait(&mut self, ev: &ActiveEventLoop) {
        let Some(t) = self.table.as_mut() else { return };
        let now = t.time();
        let mut due = None;
        if let Some(run) = &mut t.live {
            if now >= run.next {
                if run.advance(&mut t.game, now) {
                    ev.exit();
                    return;
                }
                t.schedule(now);
            }
            due = t.live.as_ref().map(|a| a.next);
        }
        if t.game.network.active() {
            if now >= t.poll_at {
                t.poll_at = now + 30.;
                // Idle polls must not restart animations or reschedule a bot turn.
                if t.game.poll() {
                    t.send("network");
                }
            }
            if (t.sleeping || t.hidden) && t.game.next_tick.is_some_and(|tick| now >= tick) {
                t.send("tick");
            }
            due = Some(t.poll_at);
        }
        if !t.sleeping && !t.hidden {
            if t.game.next_tick.is_some_and(|tick| now >= tick) {
                t.send("tick")
            } else if t.paint_at.is_some_and(|p| now >= p) {
                t.send("frame")
            }
            if t.present_at.is_some_and(|p| now >= p) {
                t.present_at = None;
                t.window.request_redraw();
            }
            due = [t.paint_at, t.present_at, t.game.next_tick, due]
                .into_iter()
                .flatten()
                .min_by(f64::total_cmp);
        }
        ev.set_control_flow(due.map_or(ControlFlow::Wait, |ms| {
            ControlFlow::WaitUntil(t.epoch + Duration::from_secs_f64(ms / 1000.))
        }));
    }
}
fn main() {
    #[cfg(windows)]
    platform::install_panic_handler();
    let mut args = std::env::args_os().skip(1);
    let mut bench = None;
    match args.next().as_deref().and_then(|s| s.to_str()) {
        Some("--bench") => return tests::bench(PathBuf::from(args.next().unwrap())),
        Some("--live") => bench = Some(PathBuf::from(args.next().unwrap())),
        _ => (),
    }
    let ev = EventLoop::new().unwrap();
    ev.run_app(&mut App { table: None, bench }).unwrap()
}
