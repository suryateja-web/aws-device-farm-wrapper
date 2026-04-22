output "project_arn" {
  value = aws_devicefarm_project.detector.arn
}

output "device_pool_arn" {
  value = aws_devicefarm_device_pool.single_device.arn
}

output "device_arn" {
  value = var.device_arn
}

output "results_bucket" {
  value = aws_s3_bucket.results.bucket
}
