export type Size = { w: number; h: number; d: number }
export type Point = [number, number]
export type Face =
  | 'front'
  | 'right'
  | 'back'
  | 'left'
  | 'top'
  | 'bottom'
  | 'glue'
  | 'topLip'
  | 'bottomLip'
  | 'topLeft'
  | 'topRight'
  | 'bottomLeft'
  | 'bottomRight'
export type Panel = {
  id: Face
  // Координаты прямоугольника и его контура в общей системе развёртки, мм. Ось Y идёт вниз.
  x: number
  y: number
  w: number
  h: number
  points: Point[]
  parent?: Face
  // Линия сгиба в общих координатах. Угол в радианах при вращении по правилу правой руки в 3D с Y вверх, Z к зрителю.
  hinge?: [Point, Point]
  angle?: number
}
export type Net = {
  panels: Panel[]
  width: number
  height: number
  cuts: [Point, Point][]
  folds: [Point, Point][]
}
export type Artwork = Record<Face, HTMLCanvasElement>
