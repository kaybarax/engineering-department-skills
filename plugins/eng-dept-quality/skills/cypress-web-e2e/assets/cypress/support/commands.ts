export {}; // makes this file a module, so the declaration below is global

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cypress {
    interface Chainable {
      /** Signed-in state for this test, through the real /login page and the identity provider. Call it before cy.visit(). */
      signIn(): Chainable<void>;
    }
  }
}

interface TestUser {
  E2E_TEST_USER_EMAIL?: string;
  E2E_TEST_USER_PASSWORD?: string;
}

// The auth module may answer on another origin than the app (a gateway): set in cypress.config.ts from AUTH_REDIRECT_URI.
const auth = (path: string) => new URL(`/api/v1/auth/${path}`, Cypress.expose('AUTH_ORIGIN') as string).href;

// failOnStatusCode: false, because the message of a failed cy.request() prints its headers, session cookies included.
const session = () => cy.request({ url: auth('me'), failOnStatusCode: false }).its('status');

/** The contract's session endpoint is the proof of being signed in, not the URL or the page text. */
function expectSignedIn(): void {
  session().should('equal', 200);
}

Cypress.Commands.add('signIn', () => {
  cy.env(['E2E_TEST_USER_EMAIL', 'E2E_TEST_USER_PASSWORD'], { log: false }).then((user: TestUser) => {
    // scripts/cypress-run.mjs generates both for a local target.
    if (!user.E2E_TEST_USER_EMAIL || !user.E2E_TEST_USER_PASSWORD) {
      throw new Error('set E2E_TEST_USER_EMAIL and E2E_TEST_USER_PASSWORD to a dedicated test user');
    }
    cy.session(['sign-in', user.E2E_TEST_USER_EMAIL], signInThroughProvider, { validate: expectSignedIn, cacheAcrossSpecs: true });
  });
});

/**
 * The labels fit Keycloak and most English provider pages, with user name and password on one page or on two.
 * Change them here if yours differ. Only functions defined inside the cy.origin() callback can be used in it.
 */
function signInThroughProvider(): void {
  const app = Cypress.config('baseUrl') as string;
  session().should('equal', 401);
  // The app knows its provider, so no second setting is needed.
  cy.request({ url: auth('login'), followRedirect: false }).then((response) => {
    const provider = new URL(String(response.headers.location)).origin;
    expect(provider, 'sign-in leaves the app').not.to.equal(new URL(app).origin);

    cy.visit('/login');
    // Inside <main>, because a page header often has a second one.
    cy.get('main').contains('a, button', 'Sign in').click();
    cy.origin(provider, () => {
      const field = (label: RegExp) =>
        cy.contains('label', label).then((found) => cy.wrap((found[0] as HTMLLabelElement).control as HTMLElement));
      cy.env(['E2E_TEST_USER_EMAIL', 'E2E_TEST_USER_PASSWORD'], { log: false }).then((user: TestUser) => {
        field(/^\s*(user ?name|e-?mail)/i).type(user.E2E_TEST_USER_EMAIL ?? '');
        cy.get('body').then((body) => {
          if (body.find('input[type=password]:visible').length === 0) cy.contains('button', /^\s*(next|continue)\s*$/i).click();
        });
        // Anchored: "Show password" buttons have a label too.
        field(/^\s*password\b/i).type(user.E2E_TEST_USER_PASSWORD ?? '', { log: false });
        cy.contains('button, input[type=submit]', /^\s*(sign ?in|log ?in|continue)\s*$/i).click();
      });
    });
    // Wait until the callback has set the cookies.
    cy.location('origin').should('equal', new URL(app).origin);
  });
}
