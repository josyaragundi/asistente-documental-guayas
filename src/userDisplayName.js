export function getUserDisplayName(user) {
  const metadata = user?.user_metadata || user?.userMetadata || {};
  const profile = user?.profile || {};
  const candidates = [
    profile.name,
    profile.full_name,
    user?.name,
    user?.full_name,
    metadata.full_name,
    metadata.name,
    metadata.preferred_username,
  ];
  const name = candidates.find((value) => typeof value === "string" && value.trim());
  if (name) return name.trim();
  return user?.email?.split("@")[0] || "Cuenta";
}
