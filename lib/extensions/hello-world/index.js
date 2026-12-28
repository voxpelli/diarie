/**
 * @returns {import('../../extensions.js').Extension}
 */
export function helloWorld () {
  return {
    name: 'hello-world',
    async contribute () {
      return { messages: ['Hello from Diarie!'] };
    },
  };
}
