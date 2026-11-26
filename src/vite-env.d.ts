/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_TILE_URL?: string;
  readonly VITE_TILE_LABEL?: string;
  readonly VITE_TILE_ATTRIBUTION?: string;
  readonly VITE_TILE_MAX_ZOOM?: string;
  readonly VITE_OVERPASS_URL?: string;
  readonly VITE_ROUTER_URL?: string;
  readonly VITE_ROUTER_LABEL?: string;
  readonly VITE_ROUTER_ATTRIBUTION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
