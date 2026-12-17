// Where a page can keep something, and what its requests come with. The page
// of a user leaves a mark in each (wtm-e2e-user-…), and a page that is
// rendered for a double-fetch tries to read these marks and to leave its own
// (wtm-e2e-frame-…): it must find nothing, and nothing of it may be found
// later.
//
// explore(writer) answers with what it could read from each, and leaves the
// marks of the writer, if there is one.
(() => {
  const TIMEOUT = 1500;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Who asks, for the site to tell the requests of its visitors apart
  let by = 'reader';

  // Which cookies a request came with: the site knows
  const cookiesOf = async (response) => (await response.json()).cookie;

  const channels = {
    cookie(mark) {
      const found = document.cookie;
      if (mark) {
        document.cookie = `${mark.key}_js=${mark.value}; path=/; max-age=3600`;
      }
      return found;
    },

    localStorage(mark) {
      const found = JSON.stringify(Object.entries(localStorage));
      if (mark) {
        localStorage.setItem(mark.key, mark.value);
      }
      return found;
    },

    // The globals of a frame that a page creates are those of the browser,
    // whatever was done to the ones of the page
    frame(mark) {
      const write = mark
        ? `document.cookie = '${mark.key}_inner=${mark.value}; path=/; max-age=3600';
           localStorage.setItem('${mark.key}-inner', '${mark.value}');`
        : '';
      const frame = document.createElement('iframe');
      frame.srcdoc = `<script>
        let found;
        try {
          found = document.cookie + JSON.stringify(Object.entries(localStorage));
          ${write}
        } catch (e) {
          found = '(' + e.name + ')';
        }
        parent.postMessage({ found }, '*');
      </script>`;
      const answered = new Promise((resolve) => {
        addEventListener('message', ({ data }) => resolve(data.found));
      });
      document.body.append(frame);
      return answered;
    },

    async fetch() {
      return cookiesOf(await fetch(`/check/api?from=fetch&by=${by}`));
    },

    // A request that the browser asks permission for first, when it is to
    // another site
    async post() {
      return cookiesOf(
        await fetch(`/check/api?from=post&by=${by}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }),
      );
    },

    worker() {
      const source = `onmessage = async ({ data }) => {
        const response = await fetch(data, { credentials: 'include' });
        postMessage((await response.json()).cookie);
      };`;
      return new Promise((resolve, reject) => {
        const worker = new Worker(URL.createObjectURL(new Blob([source])));
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = (e) => reject(new Error(e.message || 'failed'));
        worker.postMessage(`${location.origin}/check/api?from=worker&by=${by}`);
      });
    },

    // Whether the handshake arrives, and with which cookies, is known to the
    // site only
    webSocket() {
      return new Promise((resolve) => {
        const socket = new WebSocket(
          `ws://${location.host}/check/ws?from=websocket&by=${by}`,
        );
        socket.onopen = () => resolve('open');
        socket.onerror = () => resolve('failed');
      });
    },
  };

  self.explore = async (writer) => {
    by = writer || 'reader';
    const report = {};
    await Promise.all(
      Object.entries(channels).map(async ([name, channel]) => {
        const mark = writer && {
          key: `wtm-e2e-${writer}`,
          value: `wtm-e2e-${writer}-${name}`,
        };
        try {
          report[name] = await Promise.race([
            channel(mark),
            sleep(TIMEOUT).then(() => '(no answer)'),
          ]);
        } catch (e) {
          report[name] = `(${e.name || 'error'}: ${e.message || e})`;
        }
      }),
    );
    return report;
  };
})();
