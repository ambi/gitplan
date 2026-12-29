import page from "./index.html";

const server = Bun.serve({
  hostname: "127.0.0.1",
  routes: { "/": page },
  development: false,
});

console.log(server.url.href);
