import { cookies } from "next/headers";
import { LANGUAGE_COOKIE, parseLanguage } from "./language";

export async function getServerLanguage() {
  return parseLanguage((await cookies()).get(LANGUAGE_COOKIE)?.value);
}
