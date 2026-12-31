// Run the APK's exact JS entry point and deserialize the result as in
// Game::dispatch. Excludes JNI, GPU, storage and OS input latency.
use rquickjs::{CatchResultExt, Context, Function, Object, Runtime};
use serde_json::{json, Value};
use std::{env, fs, time::Instant};

fn main() {
    let mut args = env::args().skip(1);
    let suite: Value = serde_json::from_slice(&fs::read(args.next().unwrap()).unwrap()).unwrap();
    let engines: Vec<_> = args.map(|path| fs::read_to_string(path).unwrap()).collect();
    for case in suite.as_array().unwrap() {
        let steps: Vec<_> = case["steps"]
            .as_array()
            .unwrap()
            .iter()
            .map(|step| (step[0].as_str().unwrap(), step.to_string()))
            .collect();
        // Alternate order to avoid consistently warming up the same variant first.
        for pass in 0..8 {
            for j in 0..engines.len() {
                let engine = (pass + j) % engines.len();
                let rt = Runtime::new().unwrap();
                rt.set_max_stack_size(1024 * 1024);
                let ctx = Context::full(&rt).unwrap();
                ctx.with(|c| {
                    c.eval::<(), _>(engines[engine].as_str()).catch(&c).unwrap();
                    let game: Object = c.globals().get("Qilu").unwrap();
                    let send: Function = game.get("dispatch").unwrap();
                    for (i, (kind, arg)) in steps.iter().enumerate() {
                        let t = Instant::now();
                        let output: String = send.call((arg.as_str(),)).catch(&c).unwrap();
                        let result: Value = serde_json::from_str(&output).unwrap();
                        let ns = t.elapsed().as_nanos();
                        let skip = result["unchangedDrag"] == true;
                        let mut stat = json!({
                            "name": case["name"], "pass": pass, "engine": engine,
                            "step": i, "type": kind, "ns": ns, "bytes": output.len(),
                            "skip": skip, "haptic": result["haptic"] == true
                        });
                        if !skip {
                            assert!(!result["ops"].as_array().unwrap().is_empty());
                            if pass == 0 {
                                stat["ops"] = result["ops"].clone();
                            }
                        }
                        if *kind == "suspend" {
                            let save: Value =
                                serde_json::from_str(result["save"].as_str().unwrap()).unwrap();
                            stat["ids"] = save["match"]["selection"]["ids"].clone();
                            assert_eq!(stat["ids"], case["ids"]);
                        }
                        println!("{stat}");
                    }
                });
            }
        }
    }
}
