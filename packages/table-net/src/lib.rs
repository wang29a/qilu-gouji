// Shared by winit and Android. Only DNS and connect run off the game thread.
// One JSON object per line. The socket, never a client field, identifies a seat.
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    io::{self, Read, Write},
    net::{IpAddr, TcpListener, TcpStream, ToSocketAddrs},
    sync::mpsc::{self, Receiver, TryRecvError},
    thread,
    time::{Duration, Instant},
};

const PORT: u16 = 37655;
const LIMIT: usize = 128 * 1024;
const TIMEOUT: Duration = Duration::from_secs(25);
const HELLO: Duration = Duration::from_secs(8);

struct Peer {
    id: u64,
    socket: TcpStream,
    input: Vec<u8>,
    output: Vec<u8>,
    ready: bool,
    received: Instant,
    ping: Instant,
    closing: bool,
}

impl Peer {
    fn new(id: u64, socket: TcpStream) -> io::Result<Self> {
        socket.set_nonblocking(true)?;
        socket.set_nodelay(true)?;
        Ok(Self {
            id,
            socket,
            input: vec![],
            output: vec![],
            ready: false,
            received: Instant::now(),
            ping: Instant::now(),
            closing: false,
        })
    }
    fn queue(&mut self, data: &Value) {
        if self.closing {
            return;
        }
        if self.output.len() > 2 * LIMIT {
            self.closing = true;
            self.output.clear();
            return;
        }
        self.output.extend(data.to_string().as_bytes());
        self.output.push(b'\n');
    }
    fn pump(&mut self, code: Option<&str>, events: &mut VecDeque<Value>) -> io::Result<bool> {
        let host = code.is_some();
        if self.received.elapsed() > if self.ready { TIMEOUT } else { HELLO } {
            return Ok(false);
        }
        if self.ready && self.ping.elapsed() >= Duration::from_secs(5) {
            self.queue(&json!({"ping":1}));
            self.ping = Instant::now();
        }
        if !self.output.is_empty() {
            match self.socket.write(&self.output) {
                Ok(n) => {
                    self.output.drain(..n);
                }
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => {}
                Err(e) => return Err(e),
            }
        }
        if self.closing {
            return Ok(!self.output.is_empty());
        }
        let max = if host { 2048 } else { LIMIT };
        if !self.input.contains(&b'\n') {
            let mut buf = [0; 16384];
            match self.socket.read(&mut buf) {
                Ok(0) => return Ok(false),
                Ok(n) => self.input.extend_from_slice(&buf[..n]),
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => return Ok(true),
                Err(e) => return Err(e),
            }
        }
        let Some(n) = self.input.iter().position(|&c| c == b'\n') else {
            return Ok(self.input.len() < max);
        };
        // Native text and image names cross a C string boundary.
        if n > max || self.input[..n].windows(6).any(|s| s == br"\u0000") {
            return Ok(false);
        }
        let msg: Value = serde_json::from_slice(&self.input[..n])?;
        self.input.drain(..=n);
        if !msg.is_object() {
            return Ok(false);
        }
        self.received = Instant::now();
        if !self.ready {
            if let Some(pin) = code {
                if msg["qilu"] != 1 || msg["code"] != pin {
                    self.queue(&json!({"error":"房码错误或游戏版本不匹配"}));
                    self.closing = true;
                } else {
                    self.ready = true;
                    // Only the authenticated hello reaches the host's seat allocator.
                    // Never include this private value in lobby or table snapshots.
                    events.push_back(json!({
                        "kind":"joined","id":self.id,"avatar":msg["avatar"],
                        "ticket":msg["ticket"],"returning":msg["returning"] == true
                    }));
                }
                return Ok(true);
            }
            self.ready = true;
        }
        if msg["ping"] != 1 {
            events.push_back(json!({"kind":"packet","id":self.id,"data":msg}));
        }
        Ok(true)
    }
}

struct Dial {
    result: Receiver<Option<Peer>>,
    start: Instant,
}

#[derive(Default)]
pub struct Network {
    listener: Option<TcpListener>,
    pin: String,
    dial: Option<Dial>,
    // Process-local only. Closing the table also forgets how to return.
    rejoin: Option<(String, Value)>,
    peers: Vec<Peer>,
    next_id: u64,
    events: VecDeque<Value>,
}

impl Network {
    pub fn active(&self) -> bool {
        self.listener.is_some()
            || self.dial.is_some()
            || !self.peers.is_empty()
            || !self.events.is_empty()
    }
    fn host(&mut self, port: u16) -> io::Result<()> {
        let socket = TcpListener::bind(("0.0.0.0", port))?;
        socket.set_nonblocking(true)?;
        let port = socket.local_addr()?.port();
        let mut ips = vec![];
        for interface in if_addrs::get_if_addrs().unwrap_or_default() {
            if let IpAddr::V4(ip) = interface.ip() {
                if !ip.is_loopback() && !ip.is_unspecified() {
                    ips.push(ip);
                }
            }
        }
        ips.sort_by_key(|ip| (!ip.is_private(), *ip));
        ips.dedup();
        let addresses: Vec<_> = ips.iter().map(|ip| format!("{ip}:{port}")).collect();
        self.pin = format!(
            "{:06}",
            getrandom::u32().map_err(|_| io::Error::other("random"))? % 1_000_000
        );
        self.listener = Some(socket);
        self.events
            .push_back(json!({"kind":"hosting","addresses":addresses,"code":self.pin}));
        Ok(())
    }
    fn join(&mut self, address: String, hello: Value) {
        let (tx, result) = mpsc::channel();
        self.dial = Some(Dial {
            result,
            start: Instant::now(),
        });
        thread::spawn(move || {
            let peer = address.to_socket_addrs().ok().and_then(|addrs| {
                addrs.filter(|a| a.is_ipv4()).take(4).find_map(|addr| {
                    let socket = TcpStream::connect_timeout(&addr, Duration::from_secs(3)).ok()?;
                    let mut peer = Peer::new(0, socket).ok()?;
                    peer.queue(&hello);
                    Some(peer)
                })
            });
            let _ = tx.send(peer);
        });
    }
    pub fn commands(&mut self, frame: &Value) {
        let Some(list) = frame["net"].as_array() else {
            return;
        };
        for item in list {
            match item["op"].as_str().unwrap_or("") {
                "close" => *self = Self::default(),
                "host" => {
                    *self = Self::default();
                    if self.host(PORT).is_err() {
                        self.events.push_back(json!({"kind":"error","message":"无法开房，请检查网络权限和端口 37655 是否被占用"}));
                    }
                }
                "join" => {
                    *self = Self::default();
                    let address = item["address"].as_str().unwrap_or("").to_owned();
                    let mut hello = json!({"qilu":1,"code":item["code"],"avatar":item["avatar"]});
                    let mut bytes = [0u8; 16];
                    if getrandom::fill(&mut bytes).is_ok() {
                        hello["ticket"] = json!(format!("{:032x}", u128::from_le_bytes(bytes)));
                        self.rejoin = Some((address.clone(), hello.clone()));
                    }
                    self.join(address, hello);
                }
                "rejoin" => {
                    if let Some((address, mut hello)) = self.rejoin.clone() {
                        self.peers.clear();
                        self.events.clear();
                        hello["returning"] = json!(true);
                        self.join(address, hello);
                    } else {
                        self.events
                            .push_back(json!({"kind":"error","message":"请重新加入牌桌"}));
                    }
                }
                "send" | "reject" => {
                    if let Some(p) = self.peers.iter_mut().find(|p| item["id"] == p.id) {
                        p.queue(&item["data"]);
                        if item["op"] == "reject" {
                            p.closing = true;
                        }
                    }
                }
                _ => (),
            }
        }
    }
    pub fn poll(&mut self) -> Option<Value> {
        if let Some(event) = self.events.pop_front() {
            return Some(event);
        }
        if let Some(dial) = &self.dial {
            match dial.result.try_recv() {
                Ok(Some(peer)) => self.peers.push(peer),
                Err(TryRecvError::Empty) if dial.start.elapsed() < HELLO => return None,
                _ => self.events.push_back(
                    json!({"kind":"error","message":"连接失败，请检查地址、端口和防火墙"}),
                ),
            }
            self.dial = None;
        }
        if let Some(listener) = &self.listener {
            if let Ok((socket, _)) = listener.accept() {
                self.next_id += 1;
                if self.peers.len() < 10 {
                    if let Ok(peer) = Peer::new(self.next_id, socket) {
                        self.peers.push(peer);
                    }
                }
            }
        }
        let pin = self.listener.as_ref().map(|_| self.pin.as_str());
        self.peers.retain_mut(|p| {
            if p.pump(pin, &mut self.events).unwrap_or(false) {
                return true;
            }
            if pin.is_none() || p.ready {
                self.events.push_back(json!({"kind":"left","id":p.id}));
            }
            false
        });
        self.events.pop_front()
    }
}
