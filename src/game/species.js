// Animal roster. Values in cents. `wild` drives the ark's volatility profile.
export const SPECIES = {
  sheep:    { name: 'Sheep',    value: 100,  wild: false, size: 'S' },
  penguin:  { name: 'Penguin',  value: 100,  wild: true,  size: 'S' },
  cow:      { name: 'Cow',      value: 200,  wild: false, size: 'M' },
  monkey:   { name: 'Monkey',   value: 300,  wild: true,  size: 'S' },
  panda:    { name: 'Panda',    value: 400,  wild: false, size: 'M' },
  lion:     { name: 'Lion',     value: 500,  wild: true,  size: 'M' },
  giraffe:  { name: 'Giraffe',  value: 700,  wild: true,  size: 'T' },
  elephant: { name: 'Elephant', value: 1000, wild: false, size: 'L' },
};
export const SPECIES_IDS = Object.keys(SPECIES);
export const CAPACITY = 10;
export const fmt = (cents) => {
  const neg = cents < 0; cents = Math.abs(Math.round(cents));
  const d = Math.floor(cents / 100), c = cents % 100;
  return (neg ? '-' : '') + '$' + d.toLocaleString('en-US') + (c ? '.' + String(c).padStart(2, '0') : (d < 1000 ? '.00' : ''));
};
