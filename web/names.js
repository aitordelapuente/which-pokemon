// Inventa nombres que suenan a Pokémon mezclando trozos de nombres reales.
const pick = a => a[Math.floor(Math.random() * a.length)];
const plain = s => s.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");

function near(a, b) { // ¿se diferencian en una letra o menos?
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}

function nameMaker(real) {
  const known = real.map(plain), single = real.filter(n => /^[A-Z][a-z]{4,}$/.test(n)), pairs = real.filter(n => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(n));
  const bad = /puta|puto|coño|cono$|polla|caca|mier|culo|fuck|shit|cunt|dick|cock|porn|sex|rape|nazi|nig|fag|cum|tit|anal|anus|slut|penis/;
  const heads = single.map(n => n.match(/^[^aeiouy]*[aeiouy]+[^aeiouy]+(?=[aeiouy])/i)?.[0]).filter(h => h && h.length < 7);
  const tails = single.map(n => n.match(/[aeiouy]+[^aeiouy]+[aeiouy]*[^aeiouy]*$/i)?.[0]).filter(t => t && t.length > 2 && t.length < 7);
  return (two, avoid) => {
    for (;;) {
      const n = two && pairs.length > 5 ? pick(pairs).split(" ")[0] + " " + pick(pairs).split(" ")[1] : pick(heads) + pick(tails);
      const p = plain(n);
      if (p.length < 5 || p.length > (two ? 16 : 10) || bad.test(p) || avoid.includes(n) || /(.)\1\1|[^aeiouy]{4}/.test(p)) continue;
      if (!known.some(k => near(k, p))) return n;
    }
  };
}
