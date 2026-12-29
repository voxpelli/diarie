/** @import { ContributorPlugin } from '../../extensions-contract-types.d.ts' */

/** @type {ContributorPlugin} */
const helloWorld = {
  name: 'hello-world',
  displayName: 'Hello World',
  description: 'A greeting, as an example to copy.',
  url: 'https://github.com/voxpelli/diarie/tree/main/lib/extensions/hello-world#readme',
  async contribute () {
    return { messages: ['Hello from Diarie!'] };
  },
};

export default helloWorld;
