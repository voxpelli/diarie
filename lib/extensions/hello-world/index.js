/** @import { ContributorPlugin } from '../../extensions-contract-types.d.ts' */

/** @type {ContributorPlugin} */
const helloWorld = {
  name: 'hello-world',
  async contribute () {
    return { messages: ['Hello from Diarie!'] };
  },
};

export default helloWorld;
