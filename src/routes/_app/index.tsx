import { createFileRoute } from "@tanstack/react-router";
import { LibraryIndex } from "#/features/games/library-index";

export const Route = createFileRoute("/_app/")({ component: LibraryIndex });
