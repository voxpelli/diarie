/** @type {import('../../extensions.js').Extension} */
const helloWorld = {
  name: 'hello-world',
  async contribute () {
    return { messages: ['Hello from Diarie!'] };
  },
};

export default helloWorld;
