const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const root = __dirname;
const port = Number(process.argv[2] || 4173);
const host = "127.0.0.1";
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};
const compressibleExtensions = new Set([
  ".css",
  ".geojson",
  ".html",
  ".js",
  ".json",
  ".svg",
]);

const server = http.createServer((request, response) => {
  let pathname;

  try {
    pathname = decodeURIComponent(
      new URL(request.url, `http://${host}:${port}`).pathname,
    );
  } catch {
    response.writeHead(400).end("Bad request");
    return;
  }

  const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  const target = path.resolve(root, relativePath);

  if (!target.startsWith(root + path.sep)) {
    response.writeHead(403).end("Forbidden");
    return;
  }

  fs.readFile(target, (error, content) => {
    if (error) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }

    const extension = path.extname(target).toLowerCase();
    const etag = `"${crypto
      .createHash("sha1")
      .update(content)
      .digest("base64url")}"`;
    const baseHeaders = {
      "Content-Type":
        mimeTypes[extension] || "application/octet-stream",
      "Cache-Control": "no-cache",
      ETag: etag,
      Vary: "Accept-Encoding",
    };

    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304, baseHeaders);
      response.end();
      return;
    }

    const acceptsGzip = /\bgzip\b/i.test(
      request.headers["accept-encoding"] || "",
    );
    const useGzip = acceptsGzip && compressibleExtensions.has(extension);
    const body = useGzip
      ? zlib.gzipSync(content, { level: 6 })
      : content;

    response.writeHead(200, {
      ...baseHeaders,
      ...(useGzip ? { "Content-Encoding": "gzip" } : {}),
    });
    response.end(body);
  });
});

server.listen(port, host, () => {
  console.log(`Preview server: http://${host}:${port}/travel.html`);
});
