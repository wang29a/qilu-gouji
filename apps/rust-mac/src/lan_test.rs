// Run after asset generation with cargo test --release lan_round -- --ignored.
// JavaScriptCore holds one Table per process, just like the installed game.
use crate::{resources, Game};
use std::{
    env, fs, io,
    net::{TcpListener, TcpStream},
    path::PathBuf,
    process::Command,
    thread,
    time::{Duration, Instant},
};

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
    game.send("down", pos, 1000.);
    game.send("up", pos, 1100.);
}

fn wait_for(game: &mut Game, label: &str, advance: bool) {
    let start = Instant::now();
    while position(game, label).is_none() {
        assert!(
            start.elapsed().as_secs() < 25,
            "Timed out waiting for {label}, turn {}",
            game.frame["turn"]
        );
        if game.poll() {
            game.send("network", [0.; 2], 2000.);
        }
        if advance && game.next_tick.is_some() {
            game.send("tick", [0.; 2], 2200.);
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
    let mut game = Game::new(&assets, path.join("solo.json"), [1100., 650.]);
    game.send("load", [0.; 2], 0.);
    tap(&mut game, "Volume2.png");
    tap(&mut game, "好友联机");
    if let Ok(code) = env::var("QILU_TEST_ROOM") {
        tap(&mut game, "加入牌桌");
        for ch in env::var("QILU_TEST_ADDR").unwrap().chars() {
            game.send(&format!("key:{ch}"), [0.; 2], 1500.);
        }
        tap(&mut game, "输入房码");
        for ch in code.chars() {
            game.send(&format!("key:{ch}"), [0.; 2], 1600.);
        }
        tap(&mut game, "加入牌桌");
        wait_for(&mut game, "托管", false);
        tap(&mut game, "托管");
        wait_for(&mut game, "等待房主发牌", false);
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
            let (mut guest, _) = relay.accept().unwrap();
            let mut host = TcpStream::connect("127.0.0.1:37655").unwrap();
            let mut send = host.try_clone().unwrap();
            let mut recv = guest.try_clone().unwrap();
            thread::spawn(move || {
                let _ = io::copy(&mut recv, &mut send);
                let _ = send.shutdown(std::net::Shutdown::Write);
            });
            let _ = io::copy(&mut host, &mut guest);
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
        wait_for(&mut game, "下一局", true);
        wait_for(&mut game, "牌友2 已离开，AI 接管", false);
        assert!(child.wait().unwrap().success());
        tap(&mut game, "解散牌桌");
        assert!(!game.network.active());
    }
    fs::remove_dir_all(path).unwrap();
}
