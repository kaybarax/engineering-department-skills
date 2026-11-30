import { templates } from './templates.mjs';

export function createNotifier({ send, log }) {
  return {
    async notify(kind, to, data) {
      const template = templates[kind];
      if (!template) throw new Error(`unknown template: ${kind}`);
      await send(to, template(data));
      log.info('notified', { kind });
    },
  };
}
