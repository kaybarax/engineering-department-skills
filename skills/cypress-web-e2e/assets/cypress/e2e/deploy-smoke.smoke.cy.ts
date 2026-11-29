// Read-only: safe against any environment. Only *.smoke.cy.ts specs run against an external target.
describe('deploy smoke', () => {
  it('service reports ready', () => {
    cy.request('/health/ready').its('status').should('equal', 200);
  });

  it('home page renders without script errors', () => {
    // An uncaught exception fails the test by itself.
    cy.visit('/', {
      onBeforeLoad(window) {
        cy.spy(window.console, 'error').as('consoleError');
      },
    });
    // Replace with the page's own heading so an error page cannot pass.
    cy.get('h1').should('have.text', '<replace: home heading>');
    cy.get('@consoleError').should('not.have.been.called');
  });
});
