// Android-only harness. Use the same runtime and stack limit as Game::dispatch.
// No wgpu, networking or app storage is involved in these measurements.
use rquickjs::{CatchResultExt, Context, Function, Object, Runtime};
use std::{env, fs, time::Instant};

fn main() {
    let mut args = env::args().skip(1);
    let input = fs::read_to_string(args.next().unwrap()).unwrap();
    let rt = Runtime::new().unwrap();
    rt.set_max_stack_size(1024 * 1024);
    let context = Context::full(&rt).unwrap();
    context.with(|ctx| {
        let count: usize = ctx
            .eval(format!("const positions = {input}; positions.length"))
            .catch(&ctx).unwrap();
        let snapshot: Function = ctx.eval("i => JSON.stringify(positions[i])").unwrap();
        let cases: Vec<Function> = args.map(|path| {
            let policy = fs::read_to_string(path).unwrap();
            ctx.eval(format!("(function(){{\n{policy}\nreturn i=>{{const s=positions[i]; return Bot.chooseBotAction(s,s.turnSubState.actor,Bot.level)}}}})()"))
                .catch(&ctx).unwrap()
        }).collect();
        for i in 0..count.min(24) {
            for choose in &cases {
                choose.call::<_, Object>((i,)).catch(&ctx).unwrap();
            }
        }
        for i in 0..count {
            let start: String = snapshot.call((i,)).unwrap();
            for j in 0..cases.len() {
                let id = (i + j) % cases.len();
                let timer = Instant::now();
                let action: Object = cases[id].call((i,)).catch(&ctx).unwrap();
                let ns = timer.elapsed().as_nanos();
                let after: String = snapshot.call((i,)).unwrap();
                assert_eq!(start, after, "decision changed the initial state");
                let json = ctx.json_stringify(action).unwrap().unwrap().to_string().unwrap();
                println!(r#"{{"index":{i},"engine":{id},"ns":{ns},"action":{json}}}"#);
            }
        }
    });
}
