/*
 * Overdracht van de launcher naar Gezinsplan (#106, shell.md §2.3): welk plan de app bij de start
 * moet openen. De lezer (één keer per pagina) staat sinds #174 in @binnenzak/core.
 */
import { createHandoffConsumer } from '@binnenzak/core'
import { APP_ID } from './format/gezinsplan'

export const consumeHandoff = createHandoffConsumer(APP_ID)
