/** The connection fields shared by every ioredis version, so BullMQ and our own client both accept it. */
export interface RedisConnectionOptions {
  host: string;
  port: number;
  db: number;
  username?: string;
  password?: string;
  tls?: Record<string, never>;
}

/** BullMQ takes connection options rather than a URL, so the URL from REDIS_URL is split here. */
export function redisOptionsFromUrl(url: string): RedisConnectionOptions {
  const { hostname, port, username, password, pathname, protocol } = new URL(url);
  return {
    host: hostname.replace(/^\[|\]$/g, ''),
    port: port ? Number(port) : 6379,
    db: pathname.length > 1 ? Number(pathname.slice(1)) : 0,
    ...(username ? { username: decodeURIComponent(username) } : {}),
    ...(password ? { password: decodeURIComponent(password) } : {}),
    ...(protocol === 'rediss:' ? { tls: {} } : {}),
  };
}
