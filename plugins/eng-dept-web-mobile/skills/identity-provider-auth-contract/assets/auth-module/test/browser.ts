/** A cookie jar that honours Path and Max-Age=0, as a browser does. */
export class Browser {
  readonly jar = new Map<string, { value: string; path: string }>();
  readonly lines: string[] = [];
  private readonly send: (request: Request) => Promise<Response>;
  private readonly origin: string;

  constructor(send: (request: Request) => Promise<Response>, origin: string) {
    this.send = send;
    this.origin = origin;
  }
  cookieHeader(path: string): string {
    return [...this.jar].filter(([, c]) => path === c.path || path.startsWith(c.path.endsWith('/') ? c.path : `${c.path}/`)).map(([n, c]) => `${n}=${c.value}`).join('; ');
  }
  async request(path: string, init: { method?: string; headers?: Record<string, string> } = {}): Promise<Response> {
    const url = new URL(path, this.origin);
    const response = await this.send(new Request(url.href, { method: init.method ?? 'GET', headers: { cookie: this.cookieHeader(url.pathname), ...init.headers } }));
    this.store(response);
    return response;
  }
  store(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      this.lines.push(line);
      const [pair = '', ...attributes] = line.split('; ');
      const [name = '', value = ''] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
      const path = attributes.find((a) => a.startsWith('Path='))?.slice(5) ?? '/';
      if (attributes.includes('Max-Age=0')) this.jar.delete(name);
      else this.jar.set(name, { value, path });
    }
  }
  snapshot(): Map<string, { value: string; path: string }> {
    return new Map(this.jar);
  }
}
