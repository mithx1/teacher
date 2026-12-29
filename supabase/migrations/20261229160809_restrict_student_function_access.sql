begin;

revoke all on function get_student_workspace_data(uuid) from public, anon, authenticated;
revoke all on function link_synthetic_student_identity(text, text, text, text) from public, anon, authenticated;
revoke all on function provision_confirmed_user(text, text, text, text) from public, anon, authenticated;

commit;