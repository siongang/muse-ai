const video = document.querySelector("video");
const controls = document.querySelector(".controls");
const sound = document.querySelector("#sound");
const play = document.querySelector("#play");
const [roll, stage] = Array.from(document.querySelectorAll("canvas"), canvas => canvas.getContext("2d"));
const motion = matchMedia("(prefers-reduced-motion: reduce)");

function reflectPlayback() {
  sound.dataset.on = String(!video.muted);
  sound.setAttribute("aria-label", video.muted ? "Unmute preview" : "Mute preview");
  play.dataset.on = String(!video.paused);
  play.setAttribute("aria-label", video.paused ? "Play preview" : "Pause preview");
}

let frame;
function draw() {
  if (video.readyState >= 2) {
    roll.drawImage(video, 0, 0, 960, 600, 0, 0, 960, 600);
    stage.drawImage(video, 960, 0, 768, 576, 0, 0, 768, 576);
  }
  if (!video.paused) frame = requestAnimationFrame(draw);
}
async function start(autoplay = false) {
  try {
    await video.play();
  } catch (error) {
    if (autoplay && error.name === "NotAllowedError" && !motion.matches) {
      video.muted = true;
      await start();
    }
  }
  reflectPlayback();
}

if (roll && stage) {
  controls.hidden = false;
  reflectPlayback();
  video.addEventListener("playing", () => {
    cancelAnimationFrame(frame);
    reflectPlayback();
    draw();
  });
  video.addEventListener("pause", reflectPlayback);
  video.addEventListener("volumechange", reflectPlayback);
  video.addEventListener("error", () => { controls.hidden = true; });
  motion.addEventListener("change", () => { if (motion.matches) video.pause(); });
  play.onclick = () => video.paused ? start() : video.pause();
  sound.onclick = () => {
    video.muted = !video.muted;
    if (video.paused && !video.muted) start();
  };
  if (!motion.matches) start(true);
}

const form = document.querySelector("form");
const email = form.elements.namedItem("email");
const submit = form.querySelector("button");
const statusText = document.querySelector("#beta-status");
email.oninput = () => {
  email.removeAttribute("aria-invalid");
  statusText.textContent = "";
};
form.onsubmit = async event => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = email.readOnly = true;
  submit.textContent = "Requesting…";
  statusText.textContent = "";
  try {
    const response = await fetch(form.action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.value.trim() }),
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 202) {
      form.reset();
      form.hidden = true;
      statusText.textContent = "Request received. We’ll email you if a spot opens.";
    } else if (response.status === 422) {
      email.setAttribute("aria-invalid", "true");
      statusText.textContent = "Check your email address and try again.";
    } else {
      statusText.textContent = "Requests are unavailable right now. Please try again later.";
    }
  } catch {
    statusText.textContent = "We couldn’t confirm your request. Please try again.";
  } finally {
    submit.disabled = email.readOnly = false;
    submit.textContent = "Request beta access";
  }
};
