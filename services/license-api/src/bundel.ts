/*
 * De bundel van binnenzak (#187, B-60): één licentie geeft toegang tot alle apps, zonder aparte
 * aankoop, prijs of staffel per app.
 *
 * Waarom een constante en geen kolom of tabel: `apps` staat al als JSON-lijst in
 * `subscriptions.apps` (migratie v1) en gaat ongewijzigd naar de claim `apps` van de token
 * (ADR-0005, geen nieuwe claim). B-41 laat geen nieuwe kolommen toe buiten die lijst.
 *
 * Dit is de standaardwaarde voor een nieuw abonnement (onboarding, #25). Nog niet in gebruik:
 * niets in de API leest deze constante vandaag. #25 MOET ze toepassen bij het aanmaken van een
 * abonnement; tot dan krijgt een nieuw abonnement alleen de apps die er expliciet in gezet worden,
 * en ziet een organisatie zonder `signaleringsplan` in `apps` die app alleen-lezen. De API valideert `apps`
 * bewust NIET tegen deze lijst: de afdwinging is zacht (ADR-0005), en een abonnement dat een app
 * weglaat, of een app die er later bijkomt, moet zonder deploy van de API kunnen. Een app die niet
 * in `apps` staat, geeft in die app `readonly` met reden `app-niet-in-licentie` (openen en
 * exporteren blijven, B-15).
 *
 * Een nieuwe app hier toevoegen = de naam zoals de app ze in `licenseState({ app })` gebruikt.
 */
export const BUNDEL_APPS: readonly string[] = Object.freeze(['gezinsplan', 'signaleringsplan'])
