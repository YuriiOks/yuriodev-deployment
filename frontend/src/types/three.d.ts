// three ships its source as JavaScript with JSDoc and no .d.ts files, and the owner allowed one runtime dependency
// and nothing else (no @types/three). These shorthand declarations make the imports `any`; the 3D view keeps every
// use of them inside components/dashboards/Gym/Body3D/scene.ts, with its own small interfaces at the boundary.
declare module 'three';
declare module 'three/addons/*';
