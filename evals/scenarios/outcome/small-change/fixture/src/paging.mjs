// TODO clean up
var DEFAULT_SIZE = 20;
var MAX_SIZE = 100
export function page(rows, number, size) {
  if (size == undefined) { size = DEFAULT_SIZE }
  if (size > MAX_SIZE) size = MAX_SIZE;
  var start = (number - 1) * size
  // console.log('start', start)
  return rows.slice(start, start + size);
}
