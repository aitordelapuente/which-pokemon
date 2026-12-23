// Música de fondo original, tocada con Web Audio (sin archivos de sonido).
// Bucle de 16 compases; cada paso es una corchea y "." es un silencio.
const MUSIC = {
  bpm: 100, volume: .7,
  chords: "C A F G  E A D G  C A F G  F E D G".split(/\s+/),
  notes: { C: [48, 64, 67, 71], A: [45, 60, 64, 67], F: [41, 60, 64, 69], G: [43, 59, 62, 67], E: [40, 59, 62, 67], D: [38, 60, 65, 69] }, // bajo y acorde (MIDI)
  tune: `76 . 79 . 76 74 72 .   . . 72 74 76 . 72 .   69 . 72 . 77 . 76 .   74 . . . . . . .
         71 . 74 . 79 . 76 .   . . 76 74 72 . 69 .   74 . 77 . 76 . 74 .   74 . . 71 . . . .
         76 . 79 . 76 74 72 .   . . 72 74 76 . 79 .   81 . 79 . 77 . 76 .   74 . . . 79 . . .
         81 . 77 . 72 . 77 .   79 . 76 . 71 . 76 .   77 . 74 . 72 . 74 .   74 . 71 . . . . .`.trim().split(/\s+/)
};

function musicStep(ctx, out, step, t) { // programa las notas de una corchea
  const beat = 30 / MUSIC.bpm, i = step % 8, [bass, ...chord] = MUSIC.notes[MUSIC.chords[Math.floor(step / 8) % 16]];
  const play = (midi, wave, vol, len) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = wave; o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .02); g.gain.exponentialRampToValueAtTime(.0005, t + len);
    o.connect(g).connect(out); o.start(t); o.stop(t + len + .02);
  };
  if (i === 0 || i === 3 || i === 4) play(bass, "triangle", i ? .13 : .18, beat * 2.4);
  play(chord[[0, 1, 2, 1, 0, 1, 2, 1][i]], "sine", .06, beat * 1.8);
  const n = MUSIC.tune[step % 128];
  if (n !== ".") play(+n, "triangle", .1, beat * 3);
}

function musicPlayer(ctx) {
  const out = ctx.createGain(), soft = ctx.createBiquadFilter();
  soft.type = "lowpass"; soft.frequency.value = 1800; out.gain.value = MUSIC.volume;
  out.connect(soft).connect(ctx.destination);
  let timer, step = 0, next = 0;
  const fill = () => {
    if (next < ctx.currentTime) next = ctx.currentTime + .08;
    for (; next < ctx.currentTime + .4; next += 30 / MUSIC.bpm) musicStep(ctx, out, step++, next);
  };
  return {
    start() { if (timer) return; out.gain.setTargetAtTime(MUSIC.volume, ctx.currentTime, .1); timer = setInterval(fill, 100); fill(); },
    stop() { clearInterval(timer); timer = 0; out.gain.setTargetAtTime(0, ctx.currentTime, .05); }
  };
}
