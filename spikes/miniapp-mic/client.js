const CLIP_SECONDS = 4;
const telegram = window.Telegram?.WebApp;
const button = document.querySelector("#start");
const output = document.querySelector("#log");

function log(text) {
  output.textContent += `${text}\n`;
}

telegram?.ready();
log(`Telegram: ${telegram?.platform ?? "not found"} ${telegram?.version ?? ""}`);

button.addEventListener("click", async () => {
  button.disabled = true;
  let stream;
  let socket;
  let context;
  try {
    // Created inside the tap, because iPhones keep audio locked until one.
    context = new AudioContext();
    await context.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    log(`Microphone: allowed, ${context.sampleRate} Hz`);

    socket = new WebSocket(`wss://${location.host}/audio`);
    socket.binaryType = "arraybuffer";
    await next(socket, "open");
    socket.send(telegram?.initData ?? "");
    await next(socket, "message");
    log("PC: connected. Speak now.");

    const recorder = context.createScriptProcessor(4096, 1, 1);
    recorder.onaudioprocess = ({ inputBuffer }) => {
      const samples = inputBuffer.getChannelData(0);
      socket.send(Int16Array.from(samples, (s) => Math.max(-1, Math.min(1, s)) * 32767));
    };
    const source = context.createMediaStreamSource(stream);
    source.connect(recorder);
    recorder.connect(context.destination);
    await new Promise((resolve) => setTimeout(resolve, CLIP_SECONDS * 1000));
    recorder.onaudioprocess = null;
    source.disconnect();
    recorder.disconnect();

    const sent = performance.now();
    socket.send("end");
    const { data } = await next(socket, "message");
    log(`Round trip: ${Math.round(performance.now() - sent)} ms. Playing it back.`);
    const clip = Float32Array.from(new Int16Array(data), (s) => s / 32767);
    const buffer = context.createBuffer(1, clip.length, context.sampleRate);
    buffer.copyToChannel(clip, 0);
    const player = context.createBufferSource();
    player.buffer = buffer;
    player.connect(context.destination);
    player.start();
    await new Promise((resolve) => {
      player.onended = resolve;
    });
    log("Done.");
  } catch (error) {
    log(`Failed: ${error.name ?? "Error"} ${error.message ?? ""}`);
  } finally {
    for (const track of stream?.getTracks() ?? []) track.stop();
    socket?.close();
    await context?.close();
    button.disabled = false;
  }
});

function next(socket, type) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No ${type} from the PC.`)), 10_000);
    socket.addEventListener(
      type,
      (event) => {
        clearTimeout(timer);
        resolve(event);
      },
      { once: true },
    );
    socket.addEventListener(
      "close",
      ({ code }) => {
        clearTimeout(timer);
        reject(
          new Error(
            code === 4401
              ? "The PC refused the sign-in. Close this page and open it again from Telegram."
              : `Closed (${code}).`,
          ),
        );
      },
      { once: true },
    );
  });
}
