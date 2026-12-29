use crate::{resources, Game, Gpu};
use serde_json::{json, Value};
use std::{path::PathBuf, time::Instant};
fn key(f: &Value, name: &str) -> Option<[f64; 2]> {
    let op = f["ops"].as_array()?.iter().find(|o| o[5] == name)?;
    let s = f["scale"].as_f64()?;
    let k = if op[0] == 1 { 0.5 } else { 0. };
    Some([
        s * (op[1].as_f64()? + k * op[3].as_f64()?),
        s * (op[2].as_f64()? + k * op[4].as_f64()?),
    ])
}
fn click(g: &mut Game, name: &str, t: f64) {
    let pt = key(&g.frame, name).unwrap_or_else(|| panic!("Missing button {name}"));
    g.send("down", pt, t);
    g.send("up", pt, t);
}
pub struct Live {
    pub next: f64,
    pub hidden: bool,
    phase: i32,
    start: f64,
    frames: Vec<[f64; 2]>,
    pub occluded: bool,
}
impl Live {
    pub fn new() -> Self {
        Self {
            next: 600.,
            phase: -1,
            start: 0.,
            frames: vec![],
            occluded: false,
            hidden: false,
        }
    }
    pub fn record(&mut self, t: f64, redraw: f64) {
        if self.phase > 0 {
            self.frames.push([t - self.start, redraw]);
        }
    }
    pub fn advance(&mut self, g: &mut Game, t: f64) -> bool {
        assert_eq!(g.size, [1100., 650.]);
        if self.phase == -1 {
            click(g, "resume.png", t);
            self.next = t + 900.;
        } else {
            if self.phase > 0 {
                println!(
                    "{}",
                    json!({"frames":self.frames,"hidden":self.occluded||self.hidden})
                );
            }
            if self.phase == 6 {
                return true;
            }
            self.frames.clear();
            click(g, "Pause.png", t);
            self.start = t;
            self.occluded = self.hidden;
            click(g, "RotateCcw.png", t);
            self.next = t + 1400.;
        }
        self.phase += 1;
        false
    }
}
pub fn bench(dir: PathBuf) {
    let (mut gpu, _) = Gpu::new(None);
    let target = gpu.offscreen(2200, 1300);
    let mut g = Game::new(&resources(), dir.join("rust.json"), [1100., 650.]);
    let script = std::fs::read_to_string(dir.join("events.jsonl")).unwrap();
    let mut rows = vec![];
    for line in script.lines() {
        let e: Value = serde_json::from_str(line).unwrap();
        let start = Instant::now();
        g.send(
            e[0].as_str().unwrap(),
            [e[1].as_f64().unwrap(), e[2].as_f64().unwrap()],
            e[3].as_f64().unwrap(),
        );
        let mid = Instant::now();
        gpu.draw(&g.frame, &target, 2., true);
        let end = Instant::now();
        rows.push(json!([
            e[4],
            (mid - start).as_secs_f64() * 1000.,
            (end - mid).as_secs_f64() * 1000.,
            g.frame["ops"].as_array().unwrap().len(),
            gpu.renderer.last_draw_count
        ]));
        if let Some(name) = e[5].as_str() {
            gpu.snapshot(&target, &dir.join(format!("rust-{name}.png")));
        }
    }
    println!("{}", json!(rows));
    if dir.join("smoke").exists() {
        smoke(g, gpu, target, dir);
    }
}
fn smoke(mut g: Game, mut gpu: Gpu, target: wgpu::Texture, dir: PathBuf) {
    let mut now = 100000.;
    let mut ticks = 0;
    let saved = dir.join("smoke.json");
    if saved.exists() {
        std::fs::remove_file(&saved).unwrap();
    }
    let backup = saved.with_extension("bak");
    if backup.exists() {
        std::fs::remove_file(backup).unwrap();
    }
    g = Game::new(&resources(), saved.clone(), g.size);
    g.send("load", [0.; 2], now);
    click(&mut g, "quick.png", now);
    for i in 0..700 {
        now += 5000.;
        if key(&g.frame, "下一局").is_some() {
            break;
        }
        if key(&g.frame, "托管").is_some() {
            click(&mut g, "托管", now)
        }
        g.send("tick", [0.; 2], now);
        if i % 20 == 0 {
            gpu.draw(&g.frame, &target, 2., true)
        }
        ticks += 1;
    }
    assert!(key(&g.frame, "下一局").is_some());
    let original = std::fs::read(&saved).unwrap();
    for btn in ["逐手复盘", "我的决策", "从此重打", "Pause.png", "退出重打"] {
        click(&mut g, btn, now);
        gpu.draw(&g.frame, &target, 2., true);
    }
    assert_eq!(std::fs::read(&saved).unwrap(), original);
    let mut reopened = Game::new(&resources(), saved, g.size);
    reopened.send("load", [0.; 2], now);
    click(&mut reopened, "resume.png", now);
    assert!(key(&reopened.frame, "下一局").is_some());
    eprintln!("OK: {ticks} AI turns, replay, retry, unchanged save, restart");
}
