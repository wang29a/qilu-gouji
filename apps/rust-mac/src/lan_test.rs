// Run after asset generation with cargo test --release lan_round -- --ignored.
// JavaScriptCore holds one Table per process, just like the installed game.
use crate::{resources, Game, Gpu};
use std::{
    env, fs, io,
    io::{BufRead, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    process::Command,
    thread,
    time::{Duration, Instant},
};

fn now() -> f64 {
    static START: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_secs_f64() * 1000.
}

fn capture(game: &mut Game, name: &str) {
    if let Some(out) = env::var_os("QILU_LAN_QA") {
        if name != "offline" {
            // The report buttons are live while the six finishers are revealed.
            thread::sleep(Duration::from_millis(2550));
        }
        let (mut gpu, _) = Gpu::new(None);
        let target = gpu.offscreen(2200, 1300);
        game.send("frame", [0.; 2], now());
        gpu.draw(&game.frame, &target, 2., true);
        gpu.snapshot(&target, &PathBuf::from(out).join(format!("{name}.png")));
    }
}

fn position(game: &Game, label: &str) -> Option<[f64; 2]> {
    let op = game.frame["ops"]
        .as_array()?
        .iter()
        .rfind(|o| o[5] == label)?;
    let k = if op[0] == 1 { 0.5 } else { 0. };
    let scale = game.frame["scale"].as_f64()?;
    Some([1, 2].map(|i| scale * (op[i].as_f64().unwrap() + k * op[i + 2].as_f64().unwrap())))
}

fn tap(game: &mut Game, label: &str) {
    let pos = position(game, label).unwrap_or_else(|| panic!("Missing {label}"));
    game.send("down", pos, now());
    game.send("up", pos, now());
}

fn wait_for(game: &mut Game, label: &str, advance: bool) {
    let start = Instant::now();
    // The last board is painted under the offline sheet. Its auto button
    // cannot be used until the host has actually acknowledged the new socket.
    while position(game, label).is_none()
        || (label == "托管" && position(game, "正在回桌").is_some())
    {
        assert!(
            start.elapsed().as_secs() < 25,
            "Timed out waiting for {label}, turn {}",
            game.frame["ops"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(|op| if op[0] == 2 { op[5].as_str() } else { None })
                .take(10)
                .collect::<Vec<_>>()
                .join(" ")
        );
        if game.poll() {
            game.send("network", [0.; 2], now());
        } else {
            game.send("frame", [0.; 2], now());
        }
        if advance && game.next_tick.is_some() {
            game.send("tick", [0.; 2], now());
        }
        thread::sleep(Duration::from_millis(4));
    }
}

#[test]
#[ignore = "opens a local TCP room and needs built game assets"]
fn lan_round() {
    let assets = env::var_os("QILU_TEST_ASSETS")
        .map(PathBuf::from)
        .unwrap_or_else(resources);
    let path = env::temp_dir().join(format!("qilu-lan-{}", std::process::id()));
    fs::create_dir(&path).unwrap();
    let storage = path.join("solo.json");
    let theme = env::var("QILU_LAN_THEME").unwrap_or_else(|_| "day".into());
    let original = serde_json::json!({
        "version":1,"speed":1,"muted":true,"motion":true,
        "scene":if theme=="day" {0} else {1}, "paperUI":theme=="xuan",
        "settings":{"preset":0,"level":"expert","decks":4,"series":"free","avatar":0}
    })
    .to_string();
    fs::write(&storage, &original).unwrap();
    let draft = storage.with_extension("hand");
    let original_draft = r#"{"version":1,"revision":0,"slots":{"ordinary":{"matchId":"local-1-1","seq":46,"ids":[160]}}}"#;
    fs::write(&draft, original_draft).unwrap();
    let mut game = Game::new(&assets, storage.clone(), [1100., 650.]);
    game.send("load", [0.; 2], now());
    tap(&mut game, "好友联机");
    if let Ok(code) = env::var("QILU_TEST_ROOM") {
        tap(&mut game, "加入牌桌");
        for ch in env::var("QILU_TEST_ADDR").unwrap().chars() {
            game.send(&format!("key:{ch}"), [0.; 2], now());
        }
        tap(&mut game, "输入房码");
        for ch in code.chars() {
            game.send(&format!("key:{ch}"), [0.; 2], now());
        }
        tap(&mut game, "加入牌桌");
        wait_for(&mut game, "托管", false);
        tap(&mut game, "托管");
        // The proxy drops the first socket on the first request to enable auto.
        wait_for(&mut game, "回到牌桌", false);
        capture(&mut game, "offline");
        game.send("key:enter", [0.; 2], now());
        assert!(position(&game, "正在回桌").is_some());
        wait_for(&mut game, "托管", false);
        tap(&mut game, "托管");
        wait_for(&mut game, "取消托管", false);
        wait_for(&mut game, "准备", false);
        capture(&mut game, "guest");
        game.send("key:enter", [0.; 2], now());
        wait_for(&mut game, "取消准备", false);
        wait_for(&mut game, "托管", false); // Hosting process dealt round two.
        assert!(game.frame["turn"].as_str().unwrap().contains("lan-2"));
        assert!(game.frame["save"].is_null());
    } else {
        tap(&mut game, "创建牌桌");
        wait_for(&mut game, "开始对局  1/6", false);
        let code = game.frame["ops"]
            .as_array()
            .unwrap()
            .iter()
            .find_map(|o| o[5].as_str()?.strip_prefix("房码  "))
            .unwrap()
            .to_owned();
        // A wrong room code must never allocate a seat.
        let mut wrong = qilu_table_net::Network::default();
        wrong.commands(&serde_json::json!({"net":[{
            "op":"join","address":"127.0.0.1:37655","code":"invalid","avatar":0
        }]}));
        let start = Instant::now();
        loop {
            assert!(start.elapsed().as_secs() < 5);
            assert!(!game.poll());
            if let Some(event) = wrong.poll() {
                assert_eq!(event["data"]["error"], "房码错误或游戏版本不匹配");
                break;
            }
            thread::sleep(Duration::from_millis(4));
        }
        // A different external port and a TCP relay exercise the tunnel path.
        let relay = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("localhost:{}", relay.local_addr().unwrap().port());
        thread::spawn(move || {
            for attempt in 0..2 {
                let (mut guest, _) = relay.accept().unwrap();
                let mut host = TcpStream::connect("127.0.0.1:37655").unwrap();
                let mut send = guest.try_clone().unwrap();
                let mut recv = host.try_clone().unwrap();
                thread::spawn(move || {
                    let _ = io::copy(&mut recv, &mut send);
                    let _ = send.shutdown(std::net::Shutdown::Write);
                });
                if attempt == 0 {
                    let mut reader = io::BufReader::new(&guest);
                    loop {
                        let mut line = String::new();
                        assert!(reader.read_line(&mut line).unwrap() > 0);
                        if serde_json::from_str::<serde_json::Value>(&line).unwrap()["auto"] == true
                        {
                            break;
                        }
                        host.write_all(line.as_bytes()).unwrap();
                    }
                    let _ = guest.shutdown(std::net::Shutdown::Both);
                    let _ = host.shutdown(std::net::Shutdown::Both);
                } else {
                    let _ = io::copy(&mut guest, &mut host);
                    let _ = host.shutdown(std::net::Shutdown::Write);
                }
            }
        });
        let mut child = Command::new(env::current_exe().unwrap())
            .args(["--ignored", "--exact", "lan_test::lan_round", "--nocapture"])
            .env("QILU_TEST_ROOM", code)
            .env("QILU_TEST_ADDR", address)
            .spawn()
            .unwrap();
        wait_for(&mut game, "开始对局  2/6", false);
        tap(&mut game, "开始对局  2/6");
        tap(&mut game, "托管");
        wait_for(&mut game, "等 1 人准备", true);
        assert!(position(&game, "下一局").is_none());
        wait_for(&mut game, "下一局", false);
        capture(&mut game, "ready");
        tap(&mut game, "下一局");
        tap(&mut game, "托管");
        wait_for(&mut game, "等待牌友回桌", true);
        assert!(child.wait().unwrap().success());
        tap(&mut game, "解散牌桌");
        assert!(!game.network.active());
    }
    assert_eq!(fs::read_to_string(storage).unwrap(), original);
    assert_eq!(fs::read_to_string(draft).unwrap(), original_draft);
    fs::remove_dir_all(path).unwrap();
}

// Driven by the private Android emulator. Keep the actual network and game
// loop on the desktop side and wait for the phone before accelerating play.
#[test]
#[ignore = "requires the companion Android test in qa-lan.mjs"]
fn lan_phone() {
    let dir = PathBuf::from(env::var_os("QILU_PHONE").expect("QILU_PHONE"));
    let assets = PathBuf::from(env::var_os("QILU_TEST_ASSETS").expect("QILU_TEST_ASSETS"));
    let mut game = Game::new(&assets, dir.join("solo.json"), [1100., 650.]);
    game.send("load", [0.; 2], now());
    tap(&mut game, "Volume2.png");
    tap(&mut game, "好友联机");
    tap(&mut game, "创建牌桌");
    wait_for(&mut game, "开始对局  1/6", false);
    let pin = game.frame["ops"]
        .as_array()
        .unwrap()
        .iter()
        .find_map(|o| o[5].as_str()?.strip_prefix("房码  "))
        .unwrap();
    fs::write(dir.join("room"), pin).unwrap();
    wait_for(&mut game, "开始对局  2/6", false);
    tap(&mut game, "开始对局  2/6");
    tap(&mut game, "托管");
    let barrier = |game: &mut Game, flag: &str| {
        let start = Instant::now();
        while !dir.join(flag).exists() {
            assert!(start.elapsed().as_secs() < 25, "Phone failed at {flag}");
            if game.poll() {
                game.send("network", [0.; 2], now());
            }
            thread::sleep(Duration::from_millis(5));
        }
    };
    barrier(&mut game, "auto");
    wait_for(&mut game, "等 1 人准备", true);
    assert!(position(&game, "下一局").is_none());
    wait_for(&mut game, "下一局", false);
    barrier(&mut game, "deal");
    assert!(position(&game, "下一局").is_some());
    tap(&mut game, "下一局");
    barrier(&mut game, "seen");
    assert!(game.frame["save"].is_null());
}
