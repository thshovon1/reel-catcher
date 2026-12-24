async () => {
  const input = await (await fetch("test.mp4")).blob();
  const id = "fixture";
  await ClipDB.put({ id }, input);
  const worker = new Worker("proc.js");
  const run = (job, cancel = false) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Worker timeout")), 120000);
    worker.onerror = e => reject(new Error(e.message));
    worker.onmessage = ({ data }) => {
      if (data.job !== job) return;
      if (data.type === "progress" && cancel) worker.postMessage({ op: "cancel", job });
      if (data.type === "done") {
        clearTimeout(timer);
        resolve(data);
      }
    };
    worker.postMessage({ op: "fitSize", repair: true, job, id, maxBytes: 24990000, mb: 24.99, outKey: job });
  });
  const result = await run("fit");
  if (!result.ok) throw new Error(result.reason);
  const output = await ClipDB.workGet("fit");
  if (output.type !== "video/mp4") throw new Error("Expected MP4");
  const video = document.createElement("video");
  const url = URL.createObjectURL(output);
  await new Promise((resolve, reject) => {
    video.onloadeddata = resolve;
    video.onerror = () => reject(new Error("Output failed to decode"));
    video.src = url;
  });
  URL.revokeObjectURL(url);
  const sizes = [output.size];
  for (const job of ['repeat1','repeat2']) {
    const next = await run(job);
    if (!next.ok) throw new Error(next.reason);
    const copy = await ClipDB.workGet(job);
    if (!(copy.size > 0 && copy.size <= 24990000)) throw new Error('Outside cap');
    sizes.push(copy.size);
    await ClipDB.workDel([job]);
  }
  const abort = await run("cancel", true);
  worker.terminate();
  const hash = async blob => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).join(",");
  return {
    original: input.size, sizes, size: output.size, duration: video.duration,
    cancelled: abort.cancelled && !(await ClipDB.workGet("cancel")),
    preserved: await hash(input) === await hash(await ClipDB.getData(id)),
  };
}
