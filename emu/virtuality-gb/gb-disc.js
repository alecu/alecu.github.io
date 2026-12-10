// Grid Busters placeholder CD (user decision, 2026-12-10; docs/COMPAT_SHIMS.md).
// The pod's original disc is lost. The original gb.exe reads disc block 0 and accepts it only when
// byte 5 is 'G' and byte 10 is 'B' (docs/hle/research/gb-security-check.md). This image carries those
// two bytes and zeros everywhere else; they are synthesized, not recovered from the real disc.
// The desktop writes the same image with tools/make_gb_disc.py.
export const GB_DISC_BYTES = 204800;
export function gbPlaceholderDisc() {
  const disc = new Uint8Array(GB_DISC_BYTES);
  disc[5] = 0x47; // 'G'
  disc[10] = 0x42; // 'B'
  return disc;
}
