// Agent Plugins 1.0.0: root plugin.json. The manifest is closed; vendor data would go under "extensions".
// https://agent-plugins.org/specification
const SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';

export default {
  id: 'agent-plugins',
  pluginFiles(pack, meta) {
    return [{
      path: 'plugin.json',
      json: {
        $schema: SCHEMA,
        name: pack.name,
        version: meta.version,
        description: pack.description,
        author: { ...meta.author },
        homepage: meta.homepage,
        repository: meta.repository,
        license: meta.license,
        keywords: [...pack.keywords],
      },
    }];
  },
  repoFiles() { return []; },
};
