/**
 * All the funny lines for the heartbeat message live in this folder, one file per batch.
 * Add or delete lines freely: each line is one piece of text in quotes followed by a comma.
 * {movie} is replaced by the film's name. Do not use the characters < or & (Telegram reads them as code).
 *
 * general*.ts  = work for every film.
 * doomsday*.ts = only used while Avengers: Doomsday is being watched.
 * To add a new film (say Dune): make dune.ts with its lines, then add one entry to FILM_LINES below.
 */
import { general1 } from "./general1.js";
import { general2 } from "./general2.js";
import { general3 } from "./general3.js";
import { doomsday1 } from "./doomsday1.js";
import { doomsday2 } from "./doomsday2.js";

export const GENERAL_LINES: string[] = [...general1, ...general2, ...general3];

export const FILM_LINES: { name: string; words: string[]; lines: string[] }[] = [
  // words: if the film's title contains one of these (letters and digits only, lower case), its own lines are used too.
  { name: "doomsday", words: ["doomsday", "avengers"], lines: [...doomsday1, ...doomsday2] },
];
