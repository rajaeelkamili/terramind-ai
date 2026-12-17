// A stand-in for MapLibre: jsdom has no WebGL. It keeps the layers and sources GeoMap declares, so a test can read
// what was sent to the map and replay the map's own events.
type Handler = (e?: any) => void

export class FakeMap {
  static last: FakeMap | null = null
  layers: any[]
  sources: Record<string, any> = {}
  hits: any[] = [] // what queryRenderedFeatures answers
  private on_: Record<string, Handler[]> = {}
  private el: HTMLElement
  private canvas = document.createElement('canvas')

  constructor(o: { container: HTMLElement; style: any }) {
    this.el = o.container
    this.layers = [...o.style.layers]
    for (const [id, s] of Object.entries<any>(o.style.sources)) this.sources[id] = this.source(s.data)
    FakeMap.last = this
    setTimeout(() => this.fire('load'), 0)
  }
  private source(data: unknown) {
    const s = { data, setData: async (d: unknown) => { s.data = d } }
    return s
  }
  on(ev: string, fn: Handler) { (this.on_[ev] ??= []).push(fn); return this }
  once(ev: string, fn: Handler) { return this.on(ev, fn) }
  off(ev: string, fn: Handler) { this.on_[ev] = (this.on_[ev] ?? []).filter((f) => f !== fn); return this }
  fire(ev: string, e?: any) { for (const f of [...(this.on_[ev] ?? [])]) f(e) }

  getStyle() { return { layers: this.layers, sources: this.sources } }
  getSource(id: string) { return this.sources[id] }
  addSource(id: string, s: any) { this.sources[id] = this.source(s.data) }
  removeSource(id: string) { delete this.sources[id] }
  getLayer(id: string) { return this.layers.find((l) => l.id === id) }
  addLayer(l: any) { this.layers = [...this.layers, l] }
  removeLayer(id: string) { this.layers = this.layers.filter((l) => l.id !== id) }
  queryRenderedFeatures() { return this.hits }
  getBounds() { return { getWest: () => -17.5, getEast: () => -0.8, getSouth: () => 20.5, getNorth: () => 36.2 } }
  project() { return { x: 100, y: 100 } }
  getContainer() { return this.el }
  getCanvas() { return this.canvas }
  getZoom() { return 5 }
  getPitch() { return 0 }
  getBearing() { return 0 }
  addControl() {} addImage() {} setLayoutProperty() {} setPaintProperty() {} setFilter() {} moveLayer() {}
  setTerrain() {} setSky() {} fitBounds() {} jumpTo() {} easeTo() {} stop() {} remove() {}
}

export class FakeMarker {
  private el: HTMLElement
  constructor(o: { element: HTMLElement }) { this.el = o.element }
  setLngLat() { return this }
  addTo() { return this }
  getElement() { return this.el }
  remove() {}
}

export const fakeMaplibre = () => ({
  Map: FakeMap, Marker: FakeMarker, NavigationControl: class {}, ScaleControl: class {}, setWorkerUrl() {},
})

/** GeoMap draws its hatch tiles on a 2D canvas, which jsdom does not implement. */
export function stubCanvas() {
  const ctx = new Proxy({}, { get: () => () => ({}), set: () => true })
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any
}
