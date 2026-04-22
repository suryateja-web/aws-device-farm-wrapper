# Rooter Passport ObjectDetectionService Runner

This repo is now only an orchestration wrapper for running the original Rooter app passport detector on uploaded frames.

It does not build or run a standalone detector app. The only supported flow builds the real Rooter debug APK from:

```text
/home/ec2-user/rooter-android
```

and starts Rooter's original service:

```text
com.threesixteen.app.passport.services.ObjectDetectionService
```

through the Rooter instrumentation test:

```text
/home/ec2-user/rooter-android/app/src/androidTest/java/com/threesixteen/app/passportdebug/PassportObjectDetectionDeviceFarmTest.kt
```

## Inputs

Put the frames you want to test here:

```text
/home/ec2-user/simple-android-hello-world/app/src/androidTest/assets/frames
```

Or pass a custom frames directory when you run the script:

```sh
scripts/run_rooter_devicefarm.sh rooter-passport-my-run /path/to/frames
```

You can also use an environment override:

```sh
FRAMES_DIR=/path/to/frames scripts/run_rooter_devicefarm.sh rooter-passport-my-run
```

Supported image extensions:

```text
jpg, jpeg, png, webp, bmp
```

The run script copies these frames into the Rooter repo before building:

```text
/home/ec2-user/rooter-android/app/src/androidTest/assets/frames
```

At runtime, the Rooter instrumentation test copies them into the Rooter app cache:

```text
/data/user/0/com.threesixteen.app.dev/cache/CAPTURED_FRAMES
```

That is the same location `ObjectDetectionService` reads after the normal screen-recording flow.

## Run

```sh
cd /home/ec2-user/simple-android-hello-world
scripts/run_rooter_devicefarm.sh rooter-passport-my-run
```

Optional environment override:

```sh
ROOTER_DIR=/path/to/rooter-android AWS_REGION=us-west-2 scripts/run_rooter_devicefarm.sh rooter-passport-my-run
```

The script:

1. Verifies frames exist.
2. Copies frames into Rooter's androidTest assets.
3. Builds Rooter's debug app and androidTest APK with `-PpassportDebugMode=true`.
4. Uploads the APKs and Rooter Passport test spec to AWS Device Farm.
5. Runs only `PassportObjectDetectionDeviceFarmTest`.
6. Pulls Rooter's exported passport debug artifacts.
7. Syncs the run output to the configured S3 bucket.

## Outputs

Local results are written to:

```text
/home/ec2-user/simple-android-hello-world/devicefarm-results/<run-name>
```

The expected Rooter debug zip is:

```text
devicefarm-results/<run-name>/customer-artifacts/Host_Machine_Files/$DEVICEFARM_LOG_DIR/rooter-passport-debug/passport_debug/*_passport_debug.zip
```

Useful inspection command:

```sh
unzip -p devicefarm-results/<run-name>/customer-artifacts/Host_Machine_Files/\$DEVICEFARM_LOG_DIR/rooter-passport-debug/passport_debug/*_passport_debug.zip detection.json | jq .
```

The zip usually includes:

```text
detection.json
captured_frames/
ocr_debug_crops/
passport_debug_logs.txt
metadata.json
```

## Device Farm Settings

Terraform lives in:

```text
infra/
```

Current defaults:

```text
AWS region: us-west-2
Device Farm project: rooterpassport
Device pool: detector-runner-s25-ultra
Device: Samsung Galaxy S25 Ultra
```

Apply or inspect the infrastructure with:

```sh
cd /home/ec2-user/simple-android-hello-world/infra
terraform init
terraform apply
terraform output
```

The run script expects AWS CLI credentials to already be configured in the environment.
