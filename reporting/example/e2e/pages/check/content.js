// The page is rendered by scripts, from an answer that a script asks for, and
// it is done only some time after it was loaded: what a double-fetch that
// renders the page is for.
(async () => {
  if (!self.explore) {
    // the page of a blocked visitor has no content
    return;
  }
  // A visitor in a tab is a user, who has nothing to look for
  const by = window === window.top ? 'user' : 'frame';

  // Pages say goodbye, with a request that outlives them. The frame of a
  // double-fetch is gone the moment its page was read.
  addEventListener('pagehide', () => {
    fetch(`/check/report?from=goodbye&by=${by}`, {
      keepalive: true,
      credentials: 'include',
    });
  });

  const answer = await fetch(`/check/api?from=content&by=${by}`);
  for (const text of (await answer.json()).items) {
    const item = document.createElement('li');
    item.className = 'item';
    item.textContent = text;
    document.getElementById('content').append(item);
  }

  if (by === 'frame') {
    const found = JSON.stringify(await self.explore('frame'));
    document.getElementById('probe').textContent = found;
    await fetch(
      `/check/report?${new URLSearchParams({ from: by, by, found })}`,
    );
  }

  const done = document.createElement('p');
  done.id = 'done';
  done.textContent = 'wtm-e2e content done';
  document.body.append(done);
  document.title = 'wtm-e2e content done';
})();
