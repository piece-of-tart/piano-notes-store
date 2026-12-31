# Shared by validation and installation. Cache only the verified chart bundles.
cd "$(dirname "${BASH_SOURCE[0]}")"
cache="$PWD/../../.local/monitoring"
mkdir -p "$cache/charts"
declare -A charts
while read -r sha url; do
    file="$cache/charts/${url##*/}"
    case ${url##*/} in
        kube-prometheus-stack-*.tgz) release=stack ;;
        loki-*.tgz) release=loki ;;
        alloy-*.tgz) release=alloy ;;
        *) echo "Unexpected chart $url" >&2; exit 1 ;;
    esac
    if [[ ! -s $file ]]; then
        curl --proto '=https' --proto-redir '=https' --fail --silent --show-error --location \
            --retry 3 --max-time 120 --output "$file.$BASHPID" "$url"
        mv "$file.$BASHPID" "$file"
    fi
    printf '%s  %s\n' "$sha" "$file" | sha256sum --strict --quiet -c -
    charts[$release]=$file
done < charts.lock
