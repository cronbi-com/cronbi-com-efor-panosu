/** Node tsc için kullanılan dar Deno yüzeyi. Gerçek runtime smoke testi ayrıca yapılır. */
declare namespace Deno {
  namespace env {
    function get(name: string): string | undefined;
  }
  function serve(
    handler: (request: Request) => Response | Promise<Response>,
  ): unknown;
}
