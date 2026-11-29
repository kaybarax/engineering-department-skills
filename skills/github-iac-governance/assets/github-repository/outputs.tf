output "full_name" {
  description = "owner/name."
  value       = github_repository.this.full_name
}

output "environments" {
  description = "Environment names."
  value       = keys(github_repository_environment.this)
}
