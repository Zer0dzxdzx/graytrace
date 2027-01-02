import { useEffect, useState } from 'react';

const secondsSince = (since: number) => Math.floor((Date.now() - since) / 1000);

/** 「已等 3 秒」，是真的等了多久。 */
function Waited({ since }: { since: number }) {
  const [seconds, setSeconds] = useState(() => secondsSince(since));
  useEffect(() => {
    const timer = setInterval(() => setSeconds(secondsSince(since)), 250);
    return () => clearInterval(timer);
  }, [since]);
  return (
    <span className="run-waited" role="timer">
      {seconds > 0 ? `已等 ${seconds} 秒` : null}
    </span>
  );
}

export default Waited;
