resource "aws_devicefarm_project" "detector" {
  name = var.project_name
}

resource "aws_devicefarm_device_pool" "single_device" {
  name        = var.device_pool_name
  description = "Single Samsung Galaxy S25 Ultra pool for detector wrapper experiments."
  project_arn = aws_devicefarm_project.detector.arn

  rule {
    attribute = "ARN"
    operator  = "IN"
    value     = jsonencode([var.device_arn])
  }
}

resource "aws_s3_bucket" "results" {
  bucket        = var.results_bucket_name
  bucket_prefix = var.results_bucket_name == null ? "detector-runner-results-" : null
}

resource "aws_s3_bucket_public_access_block" "results" {
  bucket                  = aws_s3_bucket.results.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
