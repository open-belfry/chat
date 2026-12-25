// src/core/b64.ts
function b64json(x) {
  const bytes = new TextEncoder().encode(JSON.stringify(x));
  let bin = "";
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(bin);
}
export {
  b64json
};
