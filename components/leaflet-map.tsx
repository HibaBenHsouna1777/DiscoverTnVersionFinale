"use client"

import { useEffect, useRef } from "react"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import markerIcon from "leaflet/dist/images/marker-icon.png"
import markerIconRetina from "leaflet/dist/images/marker-icon-2x.png"
import markerShadow from "leaflet/dist/images/marker-shadow.png"

const icon = L.icon({
  iconUrl: markerIcon.src,
  iconRetinaUrl: markerIconRetina.src,
  shadowUrl: markerShadow.src,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
})

interface LeafletMapProps {
  center: [number, number]
  zoom?: number
  markers?: Array<{
    position: [number, number]
    title: string
    description?: string
  }>
}

export default function LeafletMap({ center, zoom = 13, markers = [] }: LeafletMapProps) {
  const mapRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<L.Map | null>(null)

  useEffect(() => {
    if (typeof window !== "undefined" && mapRef.current && !mapInstanceRef.current) {
      // Initialize the map
      const map = L.map(mapRef.current).setView(center, zoom)
      mapInstanceRef.current = map

      // Add OpenStreetMap tile layer
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map)

      // Add markers
      markers.forEach((marker) => {
        const popup = document.createElement("div")
        const title = document.createElement("strong")
        title.textContent = marker.title
        popup.append(title)
        if (marker.description) {
          popup.append(document.createElement("br"), document.createTextNode(marker.description))
        }
        L.marker(marker.position, { icon, alt: marker.title }).addTo(map).bindPopup(popup)
      })

      // Clean up on unmount
      return () => {
        map.remove()
        mapInstanceRef.current = null
      }
    }
  }, [center, zoom, markers])

  return <div ref={mapRef} className="h-[400px] w-full rounded-lg" />
}
