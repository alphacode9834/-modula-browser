#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Modula Browser Studio — Ubuntu One-Command APK Builder Setup
# Supports Ubuntu 22.04 LTS / 24.04 LTS (x86_64)
# Installs: OpenJDK 17, Gradle 8.9, Android SDK 35 + Build-Tools 35.0.0, Node 22
# After running, open http://<ubuntu-ip>:3000 and click "Export modula.apk"
# ==============================================================================

ANDROID_SDK_DIR="/opt/android-sdk"
GRADLE_VERSION="8.9"
CMDLINE_TOOLS_URL="https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"

echo "[1/5] Installing OpenJDK 17 and core utilities..."
sudo apt-get update -y
sudo apt-get install -y openjdk-17-jdk unzip curl wget ca-certificates

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
  echo "[2/5] Installing Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
else
  echo "[2/5] Node.js $(node -v) already installed."
fi

if ! command -v gradle >/dev/null 2>&1; then
  echo "[3/5] Installing Gradle ${GRADLE_VERSION}..."
  TMP_GRADLE="$(mktemp -d)"
  curl -fsSL "https://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip" -o "${TMP_GRADLE}/gradle.zip"
  sudo mkdir -p /opt/gradle
  sudo unzip -q -o "${TMP_GRADLE}/gradle.zip" -d /opt/gradle
  sudo ln -sf "/opt/gradle/gradle-${GRADLE_VERSION}/bin/gradle" /usr/local/bin/gradle
  rm -rf "${TMP_GRADLE}"
else
  echo "[3/5] Gradle already installed: $(gradle -v | grep '^Gradle ')"
fi

echo "[4/5] Installing Android SDK Command-Line Tools & Platform 35..."
sudo mkdir -p "${ANDROID_SDK_DIR}/cmdline-tools"
if [ ! -x "${ANDROID_SDK_DIR}/cmdline-tools/latest/bin/sdkmanager" ]; then
  TMP_SDK="$(mktemp -d)"
  curl -fsSL "${CMDLINE_TOOLS_URL}" -o "${TMP_SDK}/cmdline-tools.zip"
  sudo unzip -q -o "${TMP_SDK}/cmdline-tools.zip" -d "${TMP_SDK}/extracted"
  sudo rm -rf "${ANDROID_SDK_DIR}/cmdline-tools/latest"
  sudo mv "${TMP_SDK}/extracted/cmdline-tools" "${ANDROID_SDK_DIR}/cmdline-tools/latest"
  rm -rf "${TMP_SDK}"
fi

sudo chown -R "$(id -u):$(id -g)" "${ANDROID_SDK_DIR}"
export ANDROID_HOME="${ANDROID_SDK_DIR}"
export PATH="${ANDROID_SDK_DIR}/cmdline-tools/latest/bin:${ANDROID_SDK_DIR}/platform-tools:${PATH}"

yes | sdkmanager --sdk_root="${ANDROID_SDK_DIR}" --licenses >/dev/null 2>&1 || true
sdkmanager --sdk_root="${ANDROID_SDK_DIR}" \
  "platform-tools" \
  "platforms;android-35" \
  "build-tools;35.0.0"

echo "[5/5] Writing .env and installing website dependencies..."
if [ ! -f ".env" ]; then
  cat > .env <<EOF
ANDROID_HOME=${ANDROID_SDK_DIR}
PORT=3000
EOF
elif ! grep -q "^ANDROID_HOME=" .env; then
  echo "ANDROID_HOME=${ANDROID_SDK_DIR}" >> .env
fi

npm install
npm run build

echo ""
echo "======================================================================"
echo " Modula APK Builder is ready on Ubuntu!"
echo " Start the server with:  npm run start"
echo " Open in browser:        http://localhost:3000"
echo " Or from your phone:     http://$(hostname -I | awk '{print $1}'):3000"
echo "======================================================================"
