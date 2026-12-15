'use strict';

const live = require('../live');

module.exports = (route) => {
  route('GET', '/api/events', { stream: true }, async (ctx) => {
    live.subscribe(ctx.req, ctx.res);
  });

  route('GET', '/api/events/version', {}, async () => ({ v: live.version(), t: Date.now() }));
};
