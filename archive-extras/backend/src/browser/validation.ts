/** Evaluated before shared schemas in the standalone browser bundle; never imported by the server. */
import { config } from "zod";
config({ jitless: true });
