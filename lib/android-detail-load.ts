// Bound the wait for a screen without granting late responses a second render.
export function withDetailDeadline<T>(request: Promise<T>, milliseconds = 20000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("detail_timeout")), milliseconds);
    request.then(value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); });
  });
}
