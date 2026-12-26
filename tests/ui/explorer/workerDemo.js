import { createWorldClient } from '../../../src/ui/explorer/worldClient.ts';

const status = globalThis.document.querySelector('#status');
const log = globalThis.document.querySelector('#log');
const runButton = globalThis.document.querySelector('#run');
const workerCount = globalThis.document.querySelector('#workers');
const heartbeatOutput = globalThis.document.querySelector('#heartbeat');
const settingOutput = globalThis.document.querySelector('#settings');
const fieldOutput = globalThis.document.querySelector('#field');
const canvas = globalThis.document.querySelector('#map');
const context = canvas.getContext('2d');
let factoryCount = 0;
let heartbeat = 0;
let busy = false;

const client = createWorldClient(() => {
  factoryCount++;
  workerCount.textContent = String(factoryCount);
  return new globalThis.Worker(new URL('./workerFixture.js', import.meta.url), {
    type: 'module',
  });
});

function line(message) {
  log.textContent += `${message}\n`;
}

function delay(milliseconds) {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, milliseconds);
  });
}

function draw(values) {
  const image = context.createImageData(canvas.width, canvas.height);
  const maxIndex = values.length - 1;
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const sourceIndex = Math.floor(
        ((y * canvas.width + x) * maxIndex) /
          (canvas.width * canvas.height - 1),
      );
      const shade = Math.floor(values[sourceIndex] ?? 0);
      const offset = (y * canvas.width + x) * 4;
      image.data[offset] = 40 + shade;
      image.data[offset + 1] = 80 + Math.floor(shade / 2);
      image.data[offset + 2] = 105 + Math.floor(shade / 3);
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
}

async function runFixture() {
  if (busy) {
    return;
  }
  busy = true;
  runButton.disabled = true;
  log.textContent = '';
  fieldOutput.textContent = 'waiting for C';
  status.textContent = `Running A · main-thread heartbeat ${heartbeat}`;

  const settingsA = {
    label: 'A · seed 17',
    seed: 17,
    width: 2048,
    iterations: 420_000_000,
  };
  const settingsB = {
    label: 'B · seed 41',
    seed: 41,
    width: 2048,
    iterations: 420_000_000,
  };
  const settingsC = {
    label: 'C · seed 73',
    seed: 73,
    width: 2048,
    iterations: 2_000_000,
  };

  const resultA = client.compute(settingsA, (stage) => {
    status.textContent = `${stage} · heartbeat ${heartbeat}`;
  });
  await delay(300);
  const resultB = client.compute(settingsB, (stage) => {
    status.textContent = `${stage} · heartbeat ${heartbeat}`;
  });
  line('A superseded while its synchronous worker loop was active.');
  await delay(300);
  const resultC = client.compute(settingsC, (stage) => {
    status.textContent = `${stage} · heartbeat ${heartbeat}`;
  });
  line('B superseded while its synchronous worker loop was active.');

  const [fieldsA, fieldsB, fieldsC] = await Promise.all([
    resultA,
    resultB,
    resultC,
  ]);
  const completed = fieldsC?.label ?? 'none';
  settingOutput.textContent = completed;
  if (fieldsC) {
    draw(fieldsC.values);
    fieldOutput.textContent = `${fieldsC.values.length.toLocaleString()} × Float32 · transferred`;
  }
  line(
    `Accepted: ${completed}; stale A/B results: ${Number(Boolean(fieldsA)) + Number(Boolean(fieldsB))}.`,
  );
  status.textContent = `Done · only ${completed} accepted · heartbeat ${heartbeat}`;
  busy = false;
  runButton.disabled = false;
}

runButton.addEventListener('click', () => {
  void runFixture();
});

globalThis.setInterval(() => {
  heartbeat++;
  heartbeatOutput.textContent = String(heartbeat);
  if (!busy) {
    status.textContent = `Ready · main-thread heartbeat ${heartbeat}`;
  }
}, 250);

if (new URLSearchParams(globalThis.location.search).get('autostart') === '1') {
  await runFixture();
}
