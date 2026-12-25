import { RowActions } from "./row-actions.tsx";
import { ShieldCheck, UserRound, UserRoundMinus, Link2 } from "lucide-react";
import type { Resident } from "../contracts/nest.ts";
import { indiaToday } from "../domain/ledger.ts";

type Action = "changeRole" | "transferAdmin" | "removeMember" | "invite";
export function NestmateActions({
  person,
  busy,
  choose,
}: {
  person: Resident;
  busy: boolean;
  choose: (action: Action) => void;
}) {
  return (
    <RowActions label={person.name} busy={busy}>
      {person.linked &&
        person.role === "MEMBER" &&
        person.start <= indiaToday() && (
          <button onClick={() => choose("transferAdmin")}>
            <ShieldCheck size={17} />
            Make admin
          </button>
        )}
      <button onClick={() => choose("changeRole")}>
        <UserRound size={17} />
        Make {person.role === "GUEST" ? "member" : "guest"}
      </button>
      {!person.linked && (
        <button onClick={() => choose("invite")}>
          <Link2 size={17} />
          Replace invitation
        </button>
      )}
      <button className="destructive" onClick={() => choose("removeMember")}>
        <UserRoundMinus size={17} />
        Remove from Nest
      </button>
    </RowActions>
  );
}
