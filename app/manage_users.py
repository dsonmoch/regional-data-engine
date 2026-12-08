import argparse
import os
import argilla as rg


def get_client() -> rg.Argilla:
    return rg.Argilla(
        api_url=os.getenv("ARGILLA_API_URL", "http://localhost:6900"),
        api_key=os.getenv("ARGILLA_API_KEY", "argilla.apikey"),
    )


def cmd_list(args: argparse.Namespace) -> None:
    client = get_client()
    users = list(client.users)
    if not users:
        print("No users found.")
        return
    for u in users:
        print(f"username={u.username} | id={u.id} | role={u.role}")


def cmd_create(args: argparse.Namespace) -> None:
    client = get_client()
    existing = client.users(args.username)
    if existing is not None:
        print(f"User '{existing.username}' already exists (id={existing.id}, role={existing.role}).")
        user = existing
    else:
        user = rg.User(
            username=args.username,
            password=args.password,
            first_name=args.first_name or "",
            last_name=args.last_name or "",
            role=args.role,
            client=client,
        ).create()
        print(f"Created user '{user.username}' (id={user.id}, role={user.role}).")

    if args.workspace:
        ws = client.workspaces(args.workspace)
        if ws is None:
            ws = client.workspaces.add(rg.Workspace(name=args.workspace))
        user.add_to_workspace(ws)
        print(f"Assigned '{user.username}' to workspace '{ws.name}'.")


def cmd_assign(args: argparse.Namespace) -> None:
    client = get_client()
    user = client.users(args.username)
    if user is None:
        raise SystemExit(f"User '{args.username}' not found.")
    ws = client.workspaces(args.workspace)
    if ws is None:
        raise SystemExit(f"Workspace '{args.workspace}' not found.")
    if args.remove:
        user.remove_from_workspace(ws)
        print(f"Removed '{user.username}' from '{ws.name}'.")
    else:
        user.add_to_workspace(ws)
        print(f"Added '{user.username}' to '{ws.name}'.")


def cmd_update(args: argparse.Namespace) -> None:
    client = get_client()
    user = client.users(args.username)
    if user is None:
        raise SystemExit(f"User '{args.username}' not found.")
    if args.new_username:
        user.username = args.new_username
    if args.first_name is not None:
        user.first_name = args.first_name
    if args.last_name is not None:
        user.last_name = args.last_name
    if args.role:
        user.role = args.role
    updated = user.update()
    print(f"Updated user: username={updated.username} | id={updated.id} | role={updated.role}")


def cmd_delete(args: argparse.Namespace) -> None:
    client = get_client()
    user = client.users(args.username)
    if user is None:
        raise SystemExit(f"User '{args.username}' not found.")
    user.delete()
    print(f"Deleted user '{args.username}'.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Manage Argilla users from the terminal")
    sub = parser.add_subparsers(dest="command", required=True)

    p_list = sub.add_parser("list", help="List all Argilla users")
    p_list.set_defaults(func=cmd_list)

    p_create = sub.add_parser("create", help="Create a user and optionally assign a workspace")
    p_create.add_argument("username")
    p_create.add_argument("password")
    p_create.add_argument("--role", default="annotator", choices=["owner", "admin", "annotator"])
    p_create.add_argument("--workspace", default="assam_intent_p3")
    p_create.add_argument("--first-name", default="")
    p_create.add_argument("--last-name", default="")
    p_create.set_defaults(func=cmd_create)

    p_assign = sub.add_parser("assign", help="Add or remove a user from a workspace")
    p_assign.add_argument("username")
    p_assign.add_argument("workspace")
    p_assign.add_argument("--remove", action="store_true")
    p_assign.set_defaults(func=cmd_assign)

    p_update = sub.add_parser("update", help="Update user profile or role")
    p_update.add_argument("username")
    p_update.add_argument("--new-username")
    p_update.add_argument("--first-name")
    p_update.add_argument("--last-name")
    p_update.add_argument("--role", choices=["owner", "admin", "annotator"])
    p_update.set_defaults(func=cmd_update)

    p_delete = sub.add_parser("delete", help="Delete a user")
    p_delete.add_argument("username")
    p_delete.set_defaults(func=cmd_delete)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()