/**
 * Facade recipes for the campus buildings. Each one encodes what the reference photos show
 * (see tools/overrides.json for the source of every recipe). Units are metres.
 *
 * wall      material key ("spec|tint")      bay      window bay width
 * win       {type: punched|ribbon|slit|none, w, h, sill, depth, glass, mullion}
 * ground    ground-floor treatment: {h, type: same|curtain|arcade}
 * base      plinth {h, mat}
 * parapet   height above the roof slab       cornice  {h, out, mat}
 * extras    bands, balcony, pilaster, louvre, ac (probability), xbrace
 * roof      {type: flat|barrel|dome|green|stage, mat, items: [...]}
 */
export const STYLES = {
  brick_grid: {
    wall: 'brick|#ffe2d2*1.05', trim: 'paint|#f2f1ec', bay: 3.3,
    win: { type: 'punched', w: 1.55, h: 1.85, sill: 0.95, depth: 0.24, glass: 'glass', mullion: 'cross', frame: 'frame|#f4f4f1' },
    ground: { h: 4.0, type: 'same' }, base: { h: 0.9, mat: 'concrete_tile|#9a958c*1.35' },
    parapet: 1.3, cornice: { h: 0.55, out: 0.28, mat: 'paint|#f2f1ec' }, quoins: true,
    ac: 0.12, roof: { mat: 'roof_tile|#e7c9b5', items: ['stair', 'tanks', 'condensers'] },
  },
  dorm_beige: {
    wall: 'facade_tile|#efe2c6', trim: 'paint|#f4efe2', bay: 3.0,
    win: { type: 'punched', w: 1.7, h: 1.35, sill: 1.05, depth: 0.18, glass: 'glass', mullion: 'v', frame: 'frame|#e9e6df' },
    ground: { h: 3.6, type: 'same' }, base: { h: 0.6, mat: 'concrete_tile|#8f8a80*1.35' },
    parapet: 1.1, bands: { out: 0.08, h: 0.35, mat: 'paint|#c9a57a' },
    ac: 0.55, roof: { mat: 'roof_tile|#e9cdb9', items: ['stair', 'tanks'] },
  },
  beige_ac: {
    wall: 'facade_tile|#efe7d5', trim: 'paint|#f3efe5', bay: 3.6,
    win: { type: 'punched', w: 2.2, h: 1.55, sill: 1.0, depth: 0.2, glass: 'glass', mullion: 'v', frame: 'frame|#e7e5df' },
    ground: { h: 4.6, type: 'same' }, base: { h: 0.8, mat: 'concrete_tile|#8f8a80*1.35' },
    parapet: 1.2, ac: 0.6, roof: { mat: 'roof|#7f9c8f*1.25', items: ['stair', 'condensers'], courts: true },
  },
  hall_fins: {
    wall: 'plaster|#f4f5f3*1.05', trim: 'paint|#f4f5f3', bay: 2.5,
    win: { type: 'slit', w: 0.75, from: 1.4, toTop: 3.2, depth: 0.45, glass: 'glass_dark', frame: 'frame|#cfd3d4' },
    ground: { h: 5.0, type: 'same' }, base: { h: 1.2, mat: 'concrete_tile|#b6b4ad*1.35' },
    parapet: 1.6, cornice: { h: 0.9, out: 0.35, mat: 'paint|#f4f5f3' },
    fins: { every: 1, w: 0.35, out: 0.55, mat: 'paint|#f6f6f4' }, roof: { mat: 'roof|#b2b4ae*1.25', items: ['condensers'] },
  },
  brown_pilaster: {
    wall: 'plaster|#9a7f63', trim: 'paint|#ebe7df', bay: 3.4,
    win: { type: 'punched', w: 1.9, h: 1.75, sill: 0.95, depth: 0.22, glass: 'glass_dark', mullion: 'v', frame: 'frame|#d9d6cf' },
    ground: { h: 4.0, type: 'same' }, base: { h: 0.9, mat: 'concrete_tile|#6f675d*1.35' },
    parapet: 1.2, pilaster: { every: 4, w: 0.9, out: 0.25, mat: 'paint|#ece9e2' },
    ac: 0.2, roof: { mat: 'roof_tile|#e6cbb7', items: ['stair', 'tanks'] },
  },
  white_balcony: {
    wall: 'plaster|#eceeeb', trim: 'paint|#eef0ee', bay: 3.6,
    win: { type: 'punched', w: 2.6, h: 2.0, sill: 0.85, depth: 0.15, glass: 'glass', mullion: 'v2', frame: 'frame|#c9cdcf' },
    ground: { h: 4.0, type: 'same' }, base: { h: 0.8, mat: 'concrete_tile|#8e8c86*1.35' },
    parapet: 1.2, balcony: { depth: 1.5, rail: 1.05, minLen: 14, mat: 'paint|#eef0ee' },
    ac: 0.25, roof: { mat: 'roof|#9fa59d*1.25', items: ['stair', 'tanks', 'condensers'] },
  },
  library_louvre: {
    wall: 'plaster|#f6f5f1*1.05', trim: 'paint|#f5f4f1', bay: 3.0,
    win: { type: 'ribbon', h: 2.7, sill: 0.6, depth: 0.25, glass: 'glass_green', mullion: 1.5, frame: 'frame|#cfd5d6' },
    ground: { h: 4.6, type: 'curtain' }, base: { h: 0.3, mat: 'concrete_tile|#9b9890*1.35' },
    parapet: 1.3, louvre: { fromFloor: 1, spacing: 0.55, w: 0.09, out: 0.6, mat: 'wood|#ffc38f*1.6' },
    roof: { mat: 'roof|#8fa68a*1.25', items: ['stair', 'condensers'], green: true },
  },
  admin_bands: {
    wall: 'plaster|#f6f6f3*1.05', trim: 'paint|#f6f6f3', bay: 3.4,
    win: { type: 'ribbon', h: 1.75, sill: 1.0, depth: 0.2, glass: 'glass', mullion: 1.7, frame: 'frame|#cdd1d3' },
    ground: { h: 4.2, type: 'same' }, base: { h: 0.7, mat: 'concrete_tile|#a19e97*1.35' },
    parapet: 1.4, bands: { out: 0.16, h: 1.0, mat: 'paint|#f7f7f5' }, entrance: true,
    roof: { mat: 'roof|#a7aba3*1.25', items: ['stair', 'tanks', 'sign'] },
  },
  music_orange: {
    wall: 'facade_tile|#dca37b', trim: 'paint|#f0ece4', bay: 3.2,
    win: { type: 'punched', w: 1.6, h: 1.8, sill: 0.9, depth: 0.22, glass: 'glass', mullion: 'v', frame: 'frame|#ece8e0' },
    ground: { h: 4.0, type: 'same' }, base: { h: 0.8, mat: 'concrete_tile|#8b7d6c*1.35' },
    parapet: 1.2, cornice: { h: 0.4, out: 0.18, mat: 'paint|#f0ece4' }, ac: 0.15,
    roof: { mat: 'roof_tile|#e2c4ae', items: ['stair', 'tanks'] },
  },
  plain_white: {
    wall: 'plaster|#efeee9', trim: 'paint|#f2f1ed', bay: 3.2,
    win: { type: 'punched', w: 1.4, h: 1.4, sill: 1.0, depth: 0.15, glass: 'glass', mullion: 'v', frame: 'frame|#dcdcd8' },
    ground: { h: 3.3, type: 'same' }, base: { h: 0.4, mat: 'concrete_tile|#8f8d86*1.35' },
    parapet: 0.8, roof: { mat: 'roof|#a6a8a1*1.25', items: [] },
  },
  green_roof: { special: 'green_roof' },
  stage: { special: 'stage' },
  shixin_vault: {
    wall: 'facade_tile|#f4f2ee', trim: 'paint|#f3eef0', bay: 3.6,
    win: { type: 'punched', w: 2.4, h: 1.8, sill: 1.0, depth: 0.2, glass: 'glass_green', mullion: 'v', frame: 'frame|#e8e4e6' },
    ground: { h: 5.0, type: 'same' }, base: { h: 0.9, mat: 'concrete_tile|#9a8f92*1.35' },
    parapet: 0.9, pilaster: { every: 3, w: 1.0, out: 0.22, mat: 'facade_tile|#e9b9c4' },
    roof: { type: 'barrel', mat: 'metal|#e3e6e7', rise: 0.16, items: [] },
  },
  gym_dome: {
    wall: 'facade_tile|#ecdcb6', trim: 'paint|#f0e6cf', bay: 4.2,
    win: { type: 'punched', w: 1.5, h: 2.2, sill: 1.2, depth: 0.22, glass: 'glass_green', mullion: 'cross', frame: 'frame|#f2f2ee' },
    ground: { h: 5.0, type: 'same' }, base: { h: 1.6, mat: 'facade_tile|#e8b8bf' },
    parapet: 0.8, pilaster: { every: 3, w: 1.1, out: 0.2, mat: 'mosaic|#a9c1ee' },
    roof: { type: 'dome', mat: 'metal|#dbe6e6', rise: 0.13, items: [] },
  },
  white_xbrace: {
    wall: 'facade_tile|#f2f2ef', trim: 'paint|#f6f6f4', bay: 3.6,
    win: { type: 'ribbon', h: 1.8, sill: 0.95, depth: 0.18, glass: 'glass_green', mullion: 1.8, frame: 'frame|#dadddd' },
    ground: { h: 4.2, type: 'same' }, base: { h: 0.8, mat: 'concrete_tile|#8f8d86*1.35' },
    parapet: 1.2, xbrace: { w: 0.55, out: 0.45, mat: 'paint|#fafaf8' },
    roof: { mat: 'roof|#9aa49d*1.25', items: ['stair', 'tanks', 'condensers'] },
  },
  tianmu_tile: {
    wall: 'facade_tile|#f5f4f0', trim: 'paint|#f5f2f2', bay: 3.4,
    win: { type: 'punched', w: 2.3, h: 1.6, sill: 0.95, depth: 0.18, glass: 'glass_green', mullion: 'v2', frame: 'frame|#e6e7e5' },
    ground: { h: 4.4, type: 'same' }, base: { h: 0.9, mat: 'concrete_tile|#8f8d86*1.35' },
    parapet: 1.4, pilaster: { every: 3, w: 1.0, out: 0.25, mat: 'facade_tile|#e7b4bf' },
    ac: 0.1, roof: { mat: 'roof|#99a39c*1.25', items: ['stair', 'tanks', 'condensers'] },
  },
  // generic recipes for neighbouring buildings within ~70 m of the campus edge
  ctx_apartment: {
    simple: true,
    wall: 'facade_tile|#ece3d2', trim: 'paint|#f1ede4', bay: 3.2,
    win: { type: 'punched', w: 1.8, h: 1.4, sill: 1.0, depth: 0.15, glass: 'glass', mullion: 'v', frame: 'frame|#dcd9d2' },
    ground: { h: 3.6, type: 'same' }, base: { h: 0.5, mat: 'concrete_tile|#8f8a80*1.35' },
    parapet: 1.0, ac: 0.5, balcony: { depth: 1.1, rail: 1.05, minLen: 12, mat: 'paint|#ece6da' },
    roof: { mat: 'roof_tile|#d9b8a3', items: ['stair', 'tanks'] },
  },
  ctx_school: {
    simple: true,
    wall: 'plaster|#ecebe5', trim: 'paint|#f2f1ec', bay: 3.4,
    win: { type: 'punched', w: 2.2, h: 1.7, sill: 0.9, depth: 0.16, glass: 'glass', mullion: 'v2', frame: 'frame|#d6d8d6' },
    ground: { h: 3.8, type: 'same' }, base: { h: 0.6, mat: 'concrete_tile|#9a968e*1.35' },
    parapet: 1.1, ac: 0.15, roof: { mat: 'roof|#a9ada5*1.2', items: ['stair', 'tanks'] },
  },
  ctx_office: {
    simple: true,
    wall: 'concrete_tile|#cfd2d2', trim: 'paint|#e2e4e4', bay: 3.6,
    win: { type: 'ribbon', h: 1.9, sill: 0.9, depth: 0.16, glass: 'glass', mullion: 1.6, frame: 'frame|#aab0b3' },
    ground: { h: 4.2, type: 'curtain' }, base: { h: 0.4, mat: 'concrete_tile|#8e8c86*1.35' },
    parapet: 1.2, bands: { out: 0.08, h: 0.9, mat: 'paint|#dfe1e1' }, entrance: true,
    roof: { mat: 'roof|#a6aaa4*1.2', items: ['stair', 'condensers'] },
  },
};
