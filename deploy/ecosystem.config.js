// PM2 process definitions for the VPS. Copied to /var/www/rms on every deploy.
module.exports = {
  apps: [
    {
      // One instance only: Socket.IO rooms and scheduled jobs live in this process.
      name: 'rms-api',
      cwd: '/var/www/rms/server', // .env and uploads/ are resolved from here
      script: 'dist/server.js',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '600M',
      env: { NODE_ENV: 'production' },
    },
    {
      name: 'rms-web',
      cwd: '/var/www/rms/web',
      script: 'server.js', // Next.js standalone server
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '600M',
      env: { NODE_ENV: 'production', PORT: 3100, HOSTNAME: '127.0.0.1', NEXT_TELEMETRY_DISABLED: 1 },
    },
  ],
};
