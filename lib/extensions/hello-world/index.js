/** @satisfies {import('../../extensions.js').Extension} */
export default {
  name: 'hello-world',
  async contribute () {
    return { messages: ['Hello from Diarie!'] };
  },
};
